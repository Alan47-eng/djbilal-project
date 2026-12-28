import base64
import hashlib
import hmac
import json
import time

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker

from app import auth
from app.database import get_session
from app.main import app
from app.models import Base, CartItem, Order, OrderItem, Purchase, Track, User
from app.rate_limit import limiter
from app.routers import whop as whop_router
from app.routers.whop import verify_whop_signature


@pytest.fixture
async def whop_client(tmp_path):
    database_url = URL.create(
        "sqlite+aiosqlite", database=str(tmp_path / "whop-test.db")
    )
    engine = create_async_engine(database_url)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    session_factory = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def override_session():
        async with session_factory() as session:
            yield session

    async def override_user():
        return User(
            id=1,
            email="whop-test@example.com",
            hashed_password="not-used",
            is_admin=False,
        )

    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[auth.get_current_user] = override_user
    async with session_factory() as session:
        session.add(
            User(
                id=1,
                email="whop-test@example.com",
                hashed_password="not-used",
            )
        )
        session.add_all(
            [
                Track(
                    id=1,
                    title="Track 1",
                    artist="Artist",
                    price=2.5,
                    preview_url="/preview.mp3",
                    full_file_path="/media/tracks/track.mp3",
                    is_free=False,
                    category="edit",
                    whop_plan_id="plan_test1",
                ),
                Track(
                    id=2,
                    title="Track 2",
                    artist="Artist",
                    price=3.0,
                    preview_url="/preview2.mp3",
                    full_file_path="/media/tracks/track2.mp3",
                    is_free=False,
                    category="edit",
                    whop_plan_id="plan_test2",
                ),
            ]
        )
        await session.commit()

    limiter.reset()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, session_factory
    app.dependency_overrides.pop(get_session, None)
    app.dependency_overrides.pop(auth.get_current_user, None)
    limiter.reset()
    await engine.dispose()


def _signature(secret: str, webhook_id: str, timestamp: str, body: bytes) -> str:
    if secret.startswith("whsec_"):
        key = base64.b64decode(secret.removeprefix("whsec_"))
    else:
        key = secret.encode("utf-8")
    signed_content = b".".join(
        (webhook_id.encode(), timestamp.encode(), body)
    )
    digest = hmac.new(key, signed_content, hashlib.sha256).digest()
    return f"v1,{base64.b64encode(digest).decode()}"


@pytest.mark.asyncio
async def test_checkout_order_creation_rate_limits_users_and_guests(whop_client):
    client, _session_factory = whop_client

    user_responses = [
        await client.post("/api/v1/whop/orders", json={"track_ids": [1]})
        for _ in range(11)
    ]
    guest_responses = [
        await client.post(
            "/api/v1/whop/guest/orders",
            json={"email": "guest@example.com", "track_ids": [1]},
        )
        for _ in range(6)
    ]

    assert [response.status_code for response in user_responses[:10]] == [200] * 10
    assert user_responses[10].status_code == 429
    assert [response.status_code for response in guest_responses[:5]] == [200] * 5
    assert guest_responses[5].status_code == 429


def test_whop_signature_accepts_valid_and_rejects_stale_signatures():
    secret = "ws_whop-webhook-test-key"
    body = b'{"type":"payment.succeeded"}'
    timestamp = str(int(time.time()))
    signature = _signature(secret, "event-1", timestamp, body)

    assert verify_whop_signature(secret, "event-1", timestamp, body, signature)
    assert not verify_whop_signature(
        secret, "event-1", "1", body, signature, now=1000
    )
    assert not verify_whop_signature(secret, "event-1", timestamp, body, "invalid")


def test_whop_ws_secret_is_used_literally_including_prefix():
    secret = "ws_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    body = b'{"type":"payment.succeeded"}'
    timestamp = str(int(time.time()))
    signature = _signature(secret, "event-ws-secret", timestamp, body)

    assert verify_whop_signature(
        secret, "event-ws-secret", timestamp, body, signature
    )
    assert not verify_whop_signature(
        secret.removeprefix("ws_"),
        "event-ws-secret",
        timestamp,
        body,
        signature,
    )


def test_whop_signature_accepts_standard_secret_format_and_env_whitespace():
    raw_key = b"whop-webhook-test-key"
    secret = "whsec_" + base64.b64encode(raw_key).decode().rstrip("=")
    body = b'{"type":"payment.succeeded"}'
    timestamp = str(int(time.time()))
    signature = _signature(
        "whsec_" + base64.b64encode(raw_key).decode(), "event-2", timestamp, body
    )

    assert verify_whop_signature(
        f'  "{secret}"\n', "event-2", timestamp, body, signature
    )
    assert not verify_whop_signature(
        "whsec_not-valid-base64!", "event-2", timestamp, body, signature
    )


@pytest.mark.asyncio
async def test_checkout_creates_order_using_server_configured_plans(whop_client):
    client, session_factory = whop_client
    response = await client.post(
        "/api/v1/whop/orders",
        json={"track_ids": [1, 2]},
    )

    assert response.status_code == 200
    payload = response.json()
    assert {item["plan"] for item in payload["items"]} == {
        "plan_test1",
        "plan_test2",
    }
    async with session_factory() as session:
        order = await session.scalar(
            select(Order).where(Order.platform_order_id == payload["order_id"])
        )
        items = (
            await session.scalars(
                select(OrderItem).where(OrderItem.order_id == order.id)
            )
        ).all()
        assert order.total_amount_minor == 550
        assert len(items) == 2


@pytest.mark.asyncio
async def test_guest_checkout_email_token_and_webhook_download_delivery(
    whop_client, monkeypatch, tmp_path
):
    client, session_factory = whop_client
    sent_emails = []
    monkeypatch.setattr(
        whop_router.emailer,
        "send_guest_download_email",
        lambda email, order_id, token, track_titles: sent_emails.append(
            (email, order_id, token, track_titles)
        ),
    )
    order_response = await client.post(
        "/api/v1/whop/guest/orders",
        json={"track_ids": [1], "email": "guest@example.com"},
    )
    assert order_response.status_code == 200
    payload = order_response.json()
    order_id = payload["order_id"]
    token = payload["guest_access_token"]
    assert token

    pending_status = await client.get(
        f"/api/v1/whop/guest/orders/{order_id}",
        params={"token": token},
    )
    assert pending_status.status_code == 200
    assert pending_status.json()["items"] == []
    pending_download = await client.get(
        f"/api/v1/whop/guest/orders/{order_id}/tracks/1/download",
        params={"token": token},
    )
    assert pending_download.status_code == 409
    denied_status = await client.get(
        f"/api/v1/whop/guest/orders/{order_id}",
        params={"token": "invalid"},
    )
    assert denied_status.status_code == 404

    secret = "whsec_" + base64.b64encode(b"whop-webhook-test-key").decode()
    monkeypatch.setenv("WHOP_WEBHOOK_SECRET", secret)
    body = json.dumps(
        {
            "type": "payment.succeeded",
            "data": {
                "id": "pay_guest-test",
                "metadata": {"order_id": order_id},
                "total": {
                    "amount": "2.50",
                    "currency": "usd",
                    "decimals": 2,
                    "display_decimals": 2,
                },
                "currency": "usd",
                "line_items": [{"variant_id": "plan_test1", "quantity": 1}],
            },
        },
        separators=(",", ":"),
    ).encode()
    webhook_id = "event-guest-test"
    timestamp = str(int(time.time()))
    headers = {
        "webhook-id": webhook_id,
        "webhook-timestamp": timestamp,
        "webhook-signature": _signature(secret, webhook_id, timestamp, body),
    }

    for _ in range(2):
        response = await client.post(
            "/api/v1/webhooks/whop",
            content=body,
            headers=headers,
        )
        assert response.status_code == 200

    async with session_factory() as session:
        order = await session.scalar(
            select(Order).where(Order.platform_order_id == order_id)
        )
        purchases = (await session.scalars(select(Purchase))).all()
        assert order.status == "success"
        assert order.user_id is None
        assert order.guest_email == "guest@example.com"
        assert order.guest_email_sent_at is not None
        assert purchases == []
    assert sent_emails == [("guest@example.com", order_id, token, ["Track 1"])]

    completed_status = await client.get(
        f"/api/v1/whop/guest/orders/{order_id}",
        params={"token": token},
    )
    assert completed_status.status_code == 200
    assert completed_status.json()["items"][0]["id"] == 1
    assert f"token={token}" in completed_status.json()["items"][0]["download_url"]
    wrong_track_download = await client.get(
        f"/api/v1/whop/guest/orders/{order_id}/tracks/2/download",
        params={"token": token},
    )
    assert wrong_track_download.status_code == 404
    track_file = tmp_path / "purchased.mp3"
    track_file.write_bytes(b"audio")
    monkeypatch.setattr(
        whop_router,
        "resolve_uploaded_file_path",
        lambda _path, _folder: track_file,
    )
    file_response = await client.get(
        f"/api/v1/whop/guest/orders/{order_id}/tracks/1/download-file",
        params={"token": token},
    )
    assert file_response.status_code == 200
    assert file_response.content == b"audio"


@pytest.mark.asyncio
async def test_signed_payment_webhook_delivers_tracks_idempotently(
    whop_client, monkeypatch
):
    client, session_factory = whop_client
    order_response = await client.post(
        "/api/v1/whop/orders",
        json={"track_ids": [1, 2]},
    )
    order_id = order_response.json()["order_id"]
    cart_response = await client.put(
        "/api/v1/cart",
        json={"track_ids": [1, 2]},
    )
    assert cart_response.json()["track_ids"] == [1, 2]
    secret = "whsec_" + base64.b64encode(b"whop-webhook-test-key").decode()
    monkeypatch.setenv("WHOP_WEBHOOK_SECRET", f' "{secret}" ')

    body = json.dumps(
        {
            "type": "payment.succeeded",
            "data": {
                "id": "pay_test-payment",
                "metadata": {"order_id": order_id},
                "total": {
                    "amount": "5.50",
                    "currency": "usd",
                    "decimals": 2,
                    "display_decimals": 2,
                },
                "currency": "usd",
                "line_items": [
                    {"variant_id": "plan_test1", "quantity": 1},
                    {"variant_id": "plan_test2", "quantity": 1},
                ],
            },
        },
        separators=(",", ":"),
    ).encode()
    webhook_id = "event-test-payment"
    timestamp = str(int(time.time()))
    headers = {
        "webhook-id": webhook_id,
        "webhook-timestamp": timestamp,
        "webhook-signature": _signature(secret, webhook_id, timestamp, body),
    }

    for _ in range(2):
        response = await client.post(
            "/api/v1/webhooks/whop",
            content=body,
            headers=headers,
        )
        assert response.status_code == 200

    async with session_factory() as session:
        order = await session.scalar(
            select(Order).where(Order.platform_order_id == order_id)
        )
        purchases = (await session.scalars(select(Purchase))).all()
        cart_items = (await session.scalars(select(CartItem))).all()
        assert order.status == "success"
        assert order.whop_payment_id == "pay_test-payment"
        assert len(purchases) == 2
        assert cart_items == []
    status_response = await client.get(f"/api/v1/whop/orders/{order_id}")
    assert status_response.status_code == 200
    assert status_response.json()["status"] == "success"
    assert [item["id"] for item in status_response.json()["items"]] == [1, 2]


@pytest.mark.asyncio
async def test_discounted_multi_item_payment_is_rejected(whop_client, monkeypatch):
    client, session_factory = whop_client
    order_response = await client.post(
        "/api/v1/whop/orders",
        json={"track_ids": [1, 2]},
    )
    order_id = order_response.json()["order_id"]
    secret = "whsec_" + base64.b64encode(b"whop-webhook-test-key").decode()
    monkeypatch.setenv("WHOP_WEBHOOK_SECRET", secret)

    body = json.dumps(
        {
            "type": "payment.succeeded",
            "data": {
                "id": "pay-discounted-multi-item",
                "metadata": {"order_id": order_id},
                "total": {
                    "amount": "1.00",
                    "currency": "usd",
                    "decimals": 2,
                    "display_decimals": 2,
                },
                "currency": "usd",
                "line_items": [
                    {"variant_id": "plan_test1", "quantity": 1},
                    {"variant_id": "plan_test2", "quantity": 1},
                ],
            },
        },
        separators=(",", ":"),
    ).encode()
    webhook_id = "event-discounted-multi-item"
    timestamp = str(int(time.time()))
    headers = {
        "webhook-id": webhook_id,
        "webhook-timestamp": timestamp,
        "webhook-signature": _signature(secret, webhook_id, timestamp, body),
    }

    response = await client.post(
        "/api/v1/webhooks/whop",
        content=body,
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == {"status": "rejected"}
    async with session_factory() as session:
        order = await session.scalar(
            select(Order).where(Order.platform_order_id == order_id)
        )
        purchases = (await session.scalars(select(Purchase))).all()
        assert order.status == "failed"
        assert order.whop_payment_id is None
        assert purchases == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("enabled", "allowlist"),
    [
        ("false", "whop-test@example.com"),
        ("true", "another-user@example.com"),
    ],
)
async def test_zero_amount_webhook_requires_enabled_allowlisted_test_user(
    whop_client, monkeypatch, enabled, allowlist
):
    client, session_factory = whop_client
    monkeypatch.setenv("WHOP_ALLOW_ZERO_AMOUNT_TEST_PAYMENTS", enabled)
    monkeypatch.setenv("WHOP_ZERO_AMOUNT_TEST_EMAILS", allowlist)
    order_response = await client.post(
        "/api/v1/whop/orders",
        json={"track_ids": [1, 2]},
    )
    order_id = order_response.json()["order_id"]
    secret = "whsec_" + base64.b64encode(b"whop-webhook-test-key").decode()
    monkeypatch.setenv("WHOP_WEBHOOK_SECRET", secret)

    body = json.dumps(
        {
            "type": "payment.succeeded",
            "data": {
                "id": "pay_zero-amount",
                "metadata": {"order_id": order_id},
                "total": {
                    "amount": "0.00",
                    "currency": "usd",
                    "decimals": 2,
                    "display_decimals": 2,
                },
                "currency": "usd",
                "line_items": [
                    {"variant_id": "plan_test1", "quantity": 1},
                    {"variant_id": "plan_test2", "quantity": 1},
                ],
            },
        },
        separators=(",", ":"),
    ).encode()
    webhook_id = "event-zero-amount"
    timestamp = str(int(time.time()))
    headers = {
        "webhook-id": webhook_id,
        "webhook-timestamp": timestamp,
        "webhook-signature": _signature(secret, webhook_id, timestamp, body),
    }

    response = await client.post(
        "/api/v1/webhooks/whop",
        content=body,
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == {"status": "rejected"}
    async with session_factory() as session:
        order = await session.scalar(
            select(Order).where(Order.platform_order_id == order_id)
        )
        purchases = (await session.scalars(select(Purchase))).all()
        assert order.status == "failed"
        assert order.whop_payment_id is None
        assert purchases == []


@pytest.mark.asyncio
async def test_zero_amount_webhook_delivers_only_for_allowlisted_test_user(
    whop_client, monkeypatch
):
    client, session_factory = whop_client
    monkeypatch.setenv("WHOP_ALLOW_ZERO_AMOUNT_TEST_PAYMENTS", "true")
    monkeypatch.setenv("WHOP_ZERO_AMOUNT_TEST_EMAILS", " WHOP-TEST@example.com ")
    secret = "whsec_" + base64.b64encode(b"whop-webhook-test-key").decode()
    monkeypatch.setenv("WHOP_WEBHOOK_SECRET", secret)
    order_response = await client.post(
        "/api/v1/whop/orders",
        json={"track_ids": [1]},
    )
    order_id = order_response.json()["order_id"]
    body = json.dumps(
        {
            "type": "payment.succeeded",
            "data": {
                "id": "pay_zero-test-coupon",
                "metadata": {"order_id": order_id},
                "total": {
                    "amount": "0.00",
                    "currency": "usd",
                    "decimals": 2,
                    "display_decimals": 2,
                },
                "currency": "usd",
                "line_items": [{"variant_id": "plan_test1", "quantity": 1}],
            },
        },
        separators=(",", ":"),
    ).encode()
    webhook_id = "event-zero-test-coupon"
    timestamp = str(int(time.time()))
    headers = {
        "webhook-id": webhook_id,
        "webhook-timestamp": timestamp,
        "webhook-signature": _signature(secret, webhook_id, timestamp, body),
    }

    response = await client.post(
        "/api/v1/webhooks/whop",
        content=body,
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == {"status": "success"}
    async with session_factory() as session:
        order = await session.scalar(
            select(Order).where(Order.platform_order_id == order_id)
        )
        purchases = (await session.scalars(select(Purchase))).all()
        assert order.status == "success"
        assert order.whop_payment_id == "pay_zero-test-coupon"
        assert [(purchase.user_id, purchase.track_id) for purchase in purchases] == [
            (1, 1)
        ]


@pytest.mark.asyncio
async def test_paid_track_download_requires_purchase_and_serves_file(
    whop_client, monkeypatch, tmp_path
):
    client, session_factory = whop_client
    async with session_factory() as session:
        session.add(
            User(
                id=2,
                email="another-user@example.com",
                hashed_password="not-used",
            )
        )
        session.add(Purchase(user_id=2, track_id=1))
        await session.commit()

    denied = await client.get("/tracks/1/download")
    assert denied.status_code == 403

    async with session_factory() as session:
        session.add(Purchase(user_id=1, track_id=1))
        await session.commit()

    track_file = tmp_path / "purchased-track.mp3"
    track_file.write_bytes(b"audio")
    monkeypatch.setattr(
        "app.routers.tracks.resolve_uploaded_file_path",
        lambda *_args: track_file,
    )

    download = await client.get("/tracks/1/download")
    assert download.status_code == 200
    assert download.json()["download_url"] == "/tracks/1/download-file"
    file_response = await client.get("/tracks/1/download-file")
    assert file_response.status_code == 200
    assert file_response.content == b"audio"


@pytest.mark.asyncio
async def test_order_status_is_only_visible_to_its_owner(whop_client):
    client, session_factory = whop_client
    order_response = await client.post(
        "/api/v1/whop/orders",
        json={"track_ids": [1]},
    )
    order_id = order_response.json()["order_id"]

    async with session_factory() as session:
        order = await session.scalar(
            select(Order).where(Order.platform_order_id == order_id)
        )
        session.add(
            User(
                id=2,
                email="another-user@example.com",
                hashed_password="not-used",
            )
        )
        order.user_id = 2
        await session.commit()

    response = await client.get(f"/api/v1/whop/orders/{order_id}")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_user_cart_persists_paid_tracks_and_excludes_owned_tracks(whop_client):
    client, session_factory = whop_client
    update = await client.put("/api/v1/cart", json={"track_ids": [1, 2]})
    assert update.status_code == 200
    assert update.json()["track_ids"] == [1, 2]

    async with session_factory() as session:
        session.add(Purchase(user_id=1, track_id=1))
        await session.commit()

    response = await client.get("/api/v1/cart")
    assert response.status_code == 200
    assert response.json()["track_ids"] == [2]

    update_owned = await client.put("/api/v1/cart", json={"track_ids": [1, 2]})
    assert update_owned.status_code == 200
    assert update_owned.json()["track_ids"] == [2]


@pytest.mark.asyncio
async def test_purchased_tracks_endpoint_lists_only_current_users_purchases(
    whop_client,
):
    client, session_factory = whop_client
    async with session_factory() as session:
        session.add(
            User(
                id=2,
                email="another-user@example.com",
                hashed_password="not-used",
            )
        )
        session.add_all(
            [
                Purchase(user_id=1, track_id=1),
                Purchase(user_id=2, track_id=2),
            ]
        )
        await session.commit()

    response = await client.get("/api/v1/purchases")
    assert response.status_code == 200
    assert [track["id"] for track in response.json()] == [1]
