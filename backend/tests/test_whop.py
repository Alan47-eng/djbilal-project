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
from app.models import Base, Order, OrderItem, Purchase, Track, User
from app.rate_limit import limiter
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
                    full_file_path="/track.mp3",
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
                    full_file_path="/track2.mp3",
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
    key = base64.b64decode(secret.removeprefix("ws_"))
    signed_content = b".".join(
        (webhook_id.encode(), timestamp.encode(), body)
    )
    digest = hmac.new(key, signed_content, hashlib.sha256).digest()
    return f"v1,{base64.b64encode(digest).decode()}"


def test_whop_signature_accepts_valid_and_rejects_stale_signatures():
    raw_key = b"whop-webhook-test-key"
    secret = "ws_" + base64.b64encode(raw_key).decode()
    body = b'{"type":"payment.succeeded"}'
    timestamp = str(int(time.time()))
    signature = _signature(secret, "event-1", timestamp, body)

    assert verify_whop_signature(secret, "event-1", timestamp, body, signature)
    assert not verify_whop_signature(
        secret, "event-1", "1", body, signature, now=1000
    )
    assert not verify_whop_signature(secret, "event-1", timestamp, body, "invalid")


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
async def test_signed_payment_webhook_delivers_tracks_idempotently(
    whop_client, monkeypatch
):
    client, session_factory = whop_client
    order_response = await client.post(
        "/api/v1/whop/orders",
        json={"track_ids": [1, 2]},
    )
    order_id = order_response.json()["order_id"]
    secret = "ws_" + base64.b64encode(b"whop-webhook-test-key").decode()
    monkeypatch.setenv("WHOP_WEBHOOK_SECRET", secret)

    body = json.dumps(
        {
            "type": "payment.succeeded",
            "data": {
                "id": "pay_test-payment",
                "metadata": {"order_id": order_id},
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
        assert order.status == "success"
        assert order.whop_payment_id == "pay_test-payment"
        assert len(purchases) == 2
