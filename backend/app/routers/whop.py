from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import logging
import os
import time
from decimal import Decimal, InvalidOperation
from typing import cast
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from .. import auth, emailer, schemas
from ..database import get_session
from ..dependencies import get_storage_service
from ..interfaces import BaseStorageService
from ..money import price_to_minor_units
from ..models import CartItem, Order, OrderItem, Purchase, Track, User, WhopWebhookEvent
from ..order_delivery import deliver_order as _deliver_order
from ..rate_limit import limiter
from ..utils import (
    build_download_filename,
    is_r2_object_key,
    normalize_media_url,
    resolve_uploaded_file_path,
)
from .dependencies import require_admin

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1", tags=["whop"])
WEBHOOK_TOLERANCE_SECONDS = 300


def _guest_access_token(order_id: str) -> str:
    return hmac.new(
        auth.SECRET_KEY.encode("utf-8"),
        f"guest-order:{order_id}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


async def _create_checkout_order(
    checkout: schemas.CheckoutOrderCreate,
    session: AsyncSession,
    current_user: User | None,
    guest_email: str | None = None,
) -> schemas.CheckoutOrderResponse:
    result = await session.execute(
        select(Track).where(Track.id.in_(checkout.track_ids))
    )
    tracks = result.scalars().all()
    tracks_by_id = {track.id: track for track in tracks}
    if len(tracks_by_id) != len(checkout.track_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more tracks were not found",
        )
    tracks = [tracks_by_id[track_id] for track_id in checkout.track_ids]
    if any(track.is_free or not track.whop_plan_id for track in tracks):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The cart contains a track that is not available for Whop checkout",
        )

    if current_user is not None:
        owned_result = await session.execute(
            select(Purchase.track_id).where(
                Purchase.user_id == current_user.id,
                Purchase.track_id.in_(checkout.track_ids),
            )
        )
        if owned_result.scalars().first() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The cart contains a track you already own",
            )

    priced_tracks = [(track, price_to_minor_units(track.price)) for track in tracks]
    order_id = str(uuid4())
    order_values = {
        "platform_order_id": order_id,
        "total_amount_minor": sum(
            price_minor for _, price_minor in priced_tracks
        ),
        "currency": 1,
        "status": "pending",
    }
    if current_user is None:
        if guest_email is None:
            raise RuntimeError("Guest checkout requires an email address")
        order = Order(guest_email=guest_email, **order_values)
    else:
        if current_user.id is None:
            raise RuntimeError("Authenticated user has no database ID")
        order = Order(user_id=current_user.id, **order_values)
    session.add(order)
    await session.flush()
    session.add_all(
        [
            OrderItem(
                order_id=order.id,
                track_id=track.id,
                track_title=track.title,
                price_minor=price_minor,
                whop_plan_id=track.whop_plan_id,
            )
            for track, price_minor in priced_tracks
        ]
    )
    await session.commit()
    return schemas.CheckoutOrderResponse(
        order_id=order_id,
        guest_access_token=_guest_access_token(order_id) if guest_email else None,
        items=[
            schemas.CheckoutItem(plan=track.whop_plan_id, quantity=1)
            for track in tracks
        ],
    )


async def _require_guest_order(
    session: AsyncSession, order_id: str, access_token: str
) -> Order:
    order = await session.scalar(
        select(Order).where(
            Order.platform_order_id == order_id,
            Order.user_id.is_(None),
        )
    )
    if order is None or not hmac.compare_digest(
        _guest_access_token(order_id), access_token
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Guest order not found",
        )
    return order


async def _require_guest_order_track(
    session: AsyncSession, order_id: str, track_id: int, access_token: str
) -> Track:
    order = await _require_guest_order(session, order_id, access_token)
    if order.status != "success":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The order is not ready for download",
        )
    item_exists = await session.scalar(
        select(OrderItem.id).where(
            OrderItem.order_id == order.id, OrderItem.track_id == track_id
        )
    )
    if item_exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Track is not part of this order",
        )
    track = await session.get(Track, track_id)
    if track is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Track not found"
        )
    return track


async def _send_guest_order_email_if_needed(
    session: AsyncSession, order_id: str
) -> None:
    async with session.begin():
        order = await session.scalar(
            select(Order)
            .where(
                Order.platform_order_id == order_id,
                Order.user_id.is_(None),
                Order.status == "success",
                Order.guest_email.is_not(None),
                Order.guest_email_sent_at.is_(None),
            )
            .with_for_update()
        )
        if order is None:
            return
        if not order.guest_email:
            raise RuntimeError("A guest order is missing its email address")
        track_titles = list(
            await session.scalars(
                select(OrderItem.track_title)
                .where(OrderItem.order_id == order.id)
                .order_by(OrderItem.id)
            )
        )
        await run_in_threadpool(
            emailer.send_guest_download_email,
            order.guest_email,
            order.platform_order_id,
            _guest_access_token(order_id),
            track_titles,
        )
        order.guest_email_sent_at = func.now()


def _normalize_webhook_secret(secret: str) -> str:
    normalized = secret.strip()
    if (
        len(normalized) >= 2
        and normalized[0] == normalized[-1]
        and normalized[0] in {"'", '"'}
    ):
        normalized = normalized[1:-1].strip()
    return normalized


def _webhook_key(secret: str) -> bytes:
    normalized_secret = _normalize_webhook_secret(secret)
    if normalized_secret.startswith("ws_"):
        return normalized_secret.encode("utf-8")

    has_prefix = normalized_secret.startswith("whsec_")
    encoded_secret = normalized_secret.removeprefix("whsec_")
    padded_secret = encoded_secret + "=" * (-len(encoded_secret) % 4)
    try:
        return base64.b64decode(
            padded_secret, altchars=b"-_", validate=True
        )
    except (ValueError, binascii.Error):
        return b"" if has_prefix else normalized_secret.encode("utf-8")


def _verify_whop_signature(
    secret: str,
    webhook_id: str,
    webhook_timestamp: str,
    body: bytes,
    signature_header: str,
    *,
    now: float | None = None,
) -> tuple[bool, str]:
    secret = _normalize_webhook_secret(secret)
    if not secret:
        return False, "missing_secret"
    if not webhook_id or not webhook_timestamp or not signature_header:
        return False, "missing_signature_headers"
    try:
        timestamp = int(webhook_timestamp)
    except ValueError:
        return False, "invalid_timestamp"
    current_time = time.time() if now is None else now
    if abs(current_time - timestamp) > WEBHOOK_TOLERANCE_SECONDS:
        return False, "stale_timestamp"

    key = _webhook_key(secret)
    if not key:
        return False, "invalid_secret_encoding"
    signed_content = b".".join(
        (webhook_id.encode("utf-8"), webhook_timestamp.encode("utf-8"), body)
    )
    expected = base64.b64encode(
        hmac.new(key, signed_content, hashlib.sha256).digest()
    ).decode("ascii")
    for versioned_signature in signature_header.split():
        version, separator, signature = versioned_signature.partition(",")
        if separator and version == "v1" and hmac.compare_digest(expected, signature):
            return True, "valid"
    return False, "signature_mismatch"


def verify_whop_signature(
    secret: str,
    webhook_id: str,
    webhook_timestamp: str,
    body: bytes,
    signature_header: str,
    *,
    now: float | None = None,
) -> bool:
    is_valid, _ = _verify_whop_signature(
        secret, webhook_id, webhook_timestamp, body, signature_header, now=now
    )
    return is_valid


def _payment_from_event(payload: object) -> tuple[str, dict[str, object]] | None:
    if not isinstance(payload, dict):
        return None
    event_type = payload.get("type") or payload.get("event")
    if event_type != "payment.succeeded":
        return None
    data = payload.get("data")
    if isinstance(data, dict) and isinstance(data.get("object"), dict):
        data = data["object"]
    if not isinstance(data, dict):
        return None
    payment_id = data.get("id") or data.get("payment_id")
    if not isinstance(payment_id, str) or not payment_id:
        return None
    return payment_id, data


def _paid_plan_ids(payment: dict[str, object]) -> list[str] | None:
    line_items = payment.get("line_items") or payment.get("items")
    if not isinstance(line_items, list):
        return None
    plan_ids = []
    for item in line_items:
        if not isinstance(item, dict):
            return None
        plan_id = item.get("variant_id") or item.get("plan_id")
        if not isinstance(plan_id, str):
            plan = item.get("plan")
            plan_id = plan.get("id") if isinstance(plan, dict) else plan
        if not isinstance(plan_id, str):
            return None
        quantity = item.get("quantity", 1)
        if quantity != 1:
            return None
        plan_ids.append(plan_id)
    return plan_ids


def _payment_amount_minor(payment: dict[str, object]) -> int | None:
    for key in ("amount_minor", "amount_in_cents", "total_amount_minor"):
        value = payment.get(key)
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, (str, int, float)):
                return None
            try:
                amount = Decimal(str(value))
            except InvalidOperation:
                return None
            if not amount.is_finite():
                return None
            if amount != amount.to_integral_value():
                return None
            return int(amount)

    for key in ("total", "amount", "total_amount"):
        value = payment.get(key)
        if isinstance(value, dict):
            value = value.get("amount")
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, (str, int, float)):
                return None
            try:
                amount = Decimal(str(value))
            except InvalidOperation:
                return None
            if not amount.is_finite():
                return None
            minor_amount = amount * 100
            if amount < 0 or minor_amount != minor_amount.to_integral_value():
                return None
            return int(minor_amount)
    return None


def _payment_currency(payment: dict[str, object]) -> str | None:
    currency = payment.get("currency")
    if isinstance(currency, dict):
        currency = currency.get("code") or currency.get("name")
    return currency.upper() if isinstance(currency, str) else None


def _zero_amount_test_allowed(user_email: str | None) -> bool:
    if os.getenv("WHOP_ALLOW_ZERO_AMOUNT_TEST_PAYMENTS", "").strip().lower() != "true":
        return False
    if not user_email:
        return False
    allowed_emails = {
        email.strip().casefold()
        for email in os.getenv("WHOP_ZERO_AMOUNT_TEST_EMAILS", "").split(",")
        if email.strip()
    }
    return user_email.strip().casefold() in allowed_emails


@router.get("/cart", response_model=schemas.CartResponse)
async def get_cart(
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
) -> schemas.CartResponse:
    result = await session.execute(
        select(CartItem.track_id, Track.is_free, Track.whop_plan_id)
        .join(Track, Track.id == CartItem.track_id)
        .where(CartItem.user_id == current_user.id)
        .order_by(CartItem.id)
    )
    cart_rows = result.all()
    track_ids = [row.track_id for row in cart_rows]
    if not track_ids:
        return schemas.CartResponse(track_ids=[])

    owned_result = await session.execute(
        select(Purchase.track_id).where(
            Purchase.user_id == current_user.id,
            Purchase.track_id.in_(track_ids),
        )
    )
    owned_track_ids = set(owned_result.scalars().all())
    return schemas.CartResponse(
        track_ids=[
            row.track_id
            for row in cart_rows
            if not row.is_free
            and row.whop_plan_id
            and row.track_id not in owned_track_ids
        ]
    )


@router.put("/cart", response_model=schemas.CartResponse)
async def replace_cart(
    cart: schemas.CartUpdate,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
) -> schemas.CartResponse:
    available_ids: list[int] = []
    if cart.track_ids:
        tracks_result = await session.execute(
            select(Track).where(Track.id.in_(cart.track_ids))
        )
        tracks_by_id = {track.id: track for track in tracks_result.scalars().all()}
        if len(tracks_by_id) != len(cart.track_ids):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more cart tracks were not found",
            )
        if any(
            tracks_by_id[track_id].is_free
            or not tracks_by_id[track_id].whop_plan_id
            for track_id in cart.track_ids
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Only paid tracks available through Whop can be saved in the cart",
            )
        owned_result = await session.execute(
            select(Purchase.track_id).where(
                Purchase.user_id == current_user.id,
                Purchase.track_id.in_(cart.track_ids),
            )
        )
        owned_track_ids = set(owned_result.scalars().all())
        available_ids = [
            track_id for track_id in cart.track_ids if track_id not in owned_track_ids
        ]

    await session.execute(
        delete(CartItem).where(CartItem.user_id == current_user.id)
    )
    session.add_all(
        CartItem(user_id=current_user.id, track_id=track_id)
        for track_id in available_ids
    )
    await session.commit()
    return schemas.CartResponse(track_ids=available_ids)


@router.get("/purchases", response_model=list[schemas.PurchasedTrackResponse])
async def list_purchased_tracks(
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[schemas.PurchasedTrackResponse]:
    result = await session.execute(
        select(Purchase, Track)
        .join(Track, Track.id == Purchase.track_id)
        .where(Purchase.user_id == current_user.id)
        .order_by(Purchase.purchased_at.desc(), Track.id)
    )
    return [
        schemas.PurchasedTrackResponse(
            id=track.id,
            title=track.title,
            artist=track.artist,
            cover_image_url=track.cover_image_url,
            purchased_at=purchase.purchased_at,
        )
        for purchase, track in result.all()
    ]


@router.post("/whop/orders", response_model=schemas.CheckoutOrderResponse)
@limiter.limit("10/minute")
async def create_checkout_order(
    request: Request,
    checkout: schemas.CheckoutOrderCreate,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
) -> schemas.CheckoutOrderResponse:
    return await _create_checkout_order(
        checkout=checkout,
        session=session,
        current_user=current_user,
    )


@router.post(
    "/whop/guest/orders", response_model=schemas.CheckoutOrderResponse
)
@limiter.limit("5/minute")
async def create_guest_checkout_order(
    request: Request,
    checkout: schemas.GuestCheckoutOrderCreate,
    session: AsyncSession = Depends(get_session),
) -> schemas.CheckoutOrderResponse:
    return await _create_checkout_order(
        checkout=checkout,
        session=session,
        current_user=None,
        guest_email=str(checkout.email),
    )


@router.post("/webhooks/whop")
async def receive_whop_webhook(
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
    webhook_id: str = Header(alias="webhook-id"),
    webhook_timestamp: str = Header(alias="webhook-timestamp"),
    webhook_signature: str = Header(alias="webhook-signature"),
) -> dict[str, str]:
    secret = _normalize_webhook_secret(os.getenv("WHOP_WEBHOOK_SECRET", ""))
    body = await request.body()
    is_valid, failure_reason = _verify_whop_signature(
        secret, webhook_id, webhook_timestamp, body, webhook_signature
    )
    if not is_valid:
        logger.warning(
            "Rejected Whop webhook signature: reason=%s webhook_id=%s",
            failure_reason,
            webhook_id,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Whop webhook signature",
        )
    try:
        payload = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid webhook payload",
        ) from exc

    payment_event = _payment_from_event(payload)
    if payment_event is None:
        return {"status": "ignored"}
    payment_id, payment = payment_event
    metadata = payment.get("metadata")
    order_id = metadata.get("order_id") if isinstance(metadata, dict) else None
    if not isinstance(order_id, str) or not order_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Whop payment is missing its order reference",
        )
    paid_plan_ids = _paid_plan_ids(payment)
    if paid_plan_ids is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Whop payment is missing valid line items",
        )

    result = await session.execute(
        select(Order).where(Order.platform_order_id == order_id).with_for_update()
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Whop order was not found",
        )
    items_result = await session.execute(
        select(OrderItem).where(OrderItem.order_id == order.id)
    )
    items = items_result.scalars().all()
    expected_plan_ids = sorted(item.whop_plan_id or "" for item in items)
    if not items or sorted(paid_plan_ids) != expected_plan_ids:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Whop payment items do not match the order",
        )
    payment_amount_minor = _payment_amount_minor(payment)
    payment_currency = _payment_currency(payment)
    zero_amount_test = False
    if payment_amount_minor == 0:
        owner_email = await session.scalar(
            select(User.email).where(User.id == order.user_id)
        )
        zero_amount_test = _zero_amount_test_allowed(owner_email)
    amount_mismatch = (
        payment_amount_minor != order.total_amount_minor and not zero_amount_test
    )
    if (
        payment_amount_minor is None
        or payment_amount_minor < 0
        or payment_currency != "USD"
        or order.currency != 1
        or (payment_amount_minor == 0 and not zero_amount_test)
        or amount_mismatch
    ):
        logger.warning(
            "Rejecting Whop payment %s for order %s: charged=%s %s, expected order total=%s USD",
            payment_id,
            order_id,
            payment_amount_minor,
            payment_currency,
            order.total_amount_minor,
        )
        order.status = "failed"
        await session.commit()
        return {"status": "rejected"}
    logger.info(
        "Accepted Whop payment %s for order %s: charged=%s %s, original order total=%s USD",
        payment_id,
        order_id,
        payment_amount_minor,
        payment_currency,
        order.total_amount_minor,
    )
    if zero_amount_test:
        logger.info(
            "Accepting zero-amount Whop test payment %s for order %s",
            payment_id,
            order_id,
        )
    if order.whop_payment_id and order.whop_payment_id != payment_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The order is already associated with another Whop payment",
        )

    event_exists = await session.get(WhopWebhookEvent, webhook_id)
    if event_exists is None:
        session.add(
            WhopWebhookEvent(
                id=webhook_id,
                event="payment.succeeded",
                payment_id=payment_id,
            )
        )
    order.whop_payment_id = payment_id
    if order.status in {"pending", "failed"}:
        order.status = "paid_pending_delivery"
        order.paid_at = func.now()
    await session.commit()

    try:
        await _deliver_order(session, order_id)
    except Exception:
        logger.exception("Whop payment delivery failed for order %s", order_id)
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        return {"status": "delivery_pending"}
    try:
        await _send_guest_order_email_if_needed(session, order_id)
    except Exception:
        logger.exception("Guest order email failed for order %s", order_id)
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        return {"status": "email_pending"}
    logger.info("Delivered Whop order %s from payment %s", order_id, payment_id)
    return {"status": "success"}


@router.get(
    "/whop/orders/{order_id}", response_model=schemas.WhopOrderStatusResponse
)
async def get_whop_order_status(
    order_id: str,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
) -> schemas.WhopOrderStatusResponse:
    result = await session.execute(
        select(Order).where(
            Order.platform_order_id == order_id,
            Order.user_id == current_user.id,
        )
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Whop order not found",
        )

    delivered_items: list[schemas.WhopOrderTrack] = []
    if order.status == "success":
        items_result = await session.execute(
            select(OrderItem, Track)
            .join(Track, Track.id == OrderItem.track_id)
            .where(OrderItem.order_id == order.id)
            .order_by(OrderItem.id)
        )
        delivered_items = [
            schemas.WhopOrderTrack(
                id=track.id,
                title=track.title,
                artist=track.artist,
            )
            for _, track in items_result.all()
        ]

    return schemas.WhopOrderStatusResponse(
        order_id=order.platform_order_id,
        status=cast(schemas.WhopOrderState, order.status),
        items=delivered_items,
    )


@router.get(
    "/whop/guest/orders/{order_id}",
    response_model=schemas.WhopOrderStatusResponse,
)
async def get_guest_whop_order_status(
    order_id: str,
    token: str,
    session: AsyncSession = Depends(get_session),
) -> schemas.WhopOrderStatusResponse:
    order = await _require_guest_order(session, order_id, token)
    delivered_items: list[schemas.WhopOrderTrack] = []
    if order.status == "success":
        items_result = await session.execute(
            select(OrderItem, Track)
            .join(Track, Track.id == OrderItem.track_id)
            .where(OrderItem.order_id == order.id)
            .order_by(OrderItem.id)
        )
        delivered_items = [
            schemas.WhopOrderTrack(
                id=track.id,
                title=track.title,
                artist=track.artist,
                download_url=(
                    f"/api/v1/whop/guest/orders/"
                    f"{quote(order_id, safe='')}/tracks/{track.id}/download"
                    f"?token={quote(token, safe='')}"
                ),
            )
            for _, track in items_result.all()
        ]
    return schemas.WhopOrderStatusResponse(
        order_id=order.platform_order_id,
        status=cast(schemas.WhopOrderState, order.status),
        items=delivered_items,
    )


@router.get(
    "/whop/guest/orders/{order_id}/tracks/{track_id}/download",
    response_model=schemas.DownloadResponse,
)
async def download_guest_order_track(
    order_id: str,
    track_id: int,
    token: str,
    session: AsyncSession = Depends(get_session),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> schemas.DownloadResponse:
    track = await _require_guest_order_track(session, order_id, track_id, token)
    full_path = normalize_media_url(track.full_file_path)
    if is_r2_object_key(track.full_file_path):
        download_url = storage_service.generate_signed_url(
            track.full_file_path,
            download_filename=build_download_filename(
                track.title,
                track.artist,
                track.full_file_path,
            ),
        )
    elif full_path and full_path.startswith("/media/tracks/"):
        download_url = (
            f"/api/v1/whop/guest/orders/{quote(order_id, safe='')}/"
            f"tracks/{track_id}/download-file?token={quote(token, safe='')}"
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Protected storage is not configured for this track",
        )
    return schemas.DownloadResponse(
        track_id=track_id,
        full_file_path=full_path or track.full_file_path,
        download_url=download_url,
    )


@router.get(
    "/whop/guest/orders/{order_id}/tracks/{track_id}/download-file",
    response_model=None,
)
async def download_guest_order_track_file(
    order_id: str,
    track_id: int,
    token: str,
    session: AsyncSession = Depends(get_session),
    storage_service: BaseStorageService = Depends(get_storage_service),
) -> FileResponse | RedirectResponse:
    track = await _require_guest_order_track(session, order_id, track_id, token)
    if is_r2_object_key(track.full_file_path):
        return RedirectResponse(
            url=storage_service.generate_signed_url(
                track.full_file_path,
                download_filename=build_download_filename(
                    track.title,
                    track.artist,
                    track.full_file_path,
                ),
            ),
            status_code=302,
        )
    file_path = resolve_uploaded_file_path(track.full_file_path, "tracks")
    return FileResponse(
        path=file_path,
        filename=file_path.name,
        media_type="application/octet-stream",
    )


@router.post("/admin/whop/orders/{order_id}/retry-delivery")
async def retry_whop_delivery(
    order_id: str,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
) -> dict[str, str]:
    require_admin(current_user)
    result = await session.execute(
        select(Order).where(Order.platform_order_id == order_id)
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Whop order not found"
        )
    if order.status == "success":
        try:
            await _send_guest_order_email_if_needed(session, order_id)
        except Exception as exc:
            logger.exception("Guest order email retry failed for order %s", order_id)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Guest download email could not be sent",
            ) from exc
        return {"order_id": order_id, "status": "success"}
    if order.status != "paid_pending_delivery":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only paid orders awaiting delivery can be retried",
        )
    try:
        await _deliver_order(session, order_id)
    except Exception as exc:
        logger.exception("Manual Whop delivery retry failed for order %s", order_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Track delivery retry failed; the order remains pending delivery",
        ) from exc
    try:
        await _send_guest_order_email_if_needed(session, order_id)
    except Exception as exc:
        logger.exception("Guest order email retry failed for order %s", order_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Guest download email could not be sent",
        ) from exc
    return {"order_id": order_id, "status": "success"}
