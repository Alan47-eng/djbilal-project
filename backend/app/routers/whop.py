from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import time
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import auth, schemas
from ..database import get_session
from ..money import price_to_minor_units
from ..models import Order, OrderItem, Purchase, Track, User, WhopWebhookEvent
from ..order_delivery import deliver_order as _deliver_order
from .dependencies import require_admin

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1", tags=["whop"])
WEBHOOK_TOLERANCE_SECONDS = 300


def _webhook_key(secret: str) -> bytes:
    encoded_secret = secret.removeprefix("whsec_").removeprefix("ws_")
    try:
        return base64.b64decode(encoded_secret, validate=True)
    except (ValueError, base64.binascii.Error):
        return secret.encode("utf-8")


def verify_whop_signature(
    secret: str,
    webhook_id: str,
    webhook_timestamp: str,
    body: bytes,
    signature_header: str,
    *,
    now: float | None = None,
) -> bool:
    if not secret or not webhook_id or not webhook_timestamp or not signature_header:
        return False
    try:
        timestamp = int(webhook_timestamp)
    except ValueError:
        return False
    current_time = time.time() if now is None else now
    if abs(current_time - timestamp) > WEBHOOK_TOLERANCE_SECONDS:
        return False

    signed_content = b".".join(
        (webhook_id.encode("utf-8"), webhook_timestamp.encode("utf-8"), body)
    )
    expected = base64.b64encode(
        hmac.new(_webhook_key(secret), signed_content, hashlib.sha256).digest()
    ).decode("ascii")
    for versioned_signature in signature_header.split():
        version, separator, signature = versioned_signature.partition(",")
        if separator and version == "v1" and hmac.compare_digest(expected, signature):
            return True
    return False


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


@router.post("/whop/orders", response_model=schemas.CheckoutOrderResponse)
async def create_checkout_order(
    checkout: schemas.CheckoutOrderCreate,
    current_user: User = Depends(auth.get_current_user),
    session: AsyncSession = Depends(get_session),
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
    order = Order(
        user_id=current_user.id,
        platform_order_id=order_id,
        total_amount_minor=sum(price_minor for _, price_minor in priced_tracks),
        currency=1,
        status="pending",
    )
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
        items=[
            schemas.CheckoutItem(plan=track.whop_plan_id, quantity=1)
            for track in tracks
        ],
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
    secret = os.getenv("WHOP_WEBHOOK_SECRET", "")
    body = await request.body()
    if not verify_whop_signature(
        secret, webhook_id, webhook_timestamp, body, webhook_signature
    ):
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
    if order.status == "pending":
        order.status = "paid_pending_delivery"
        order.paid_at = func.now()
    await session.commit()

    try:
        await _deliver_order(session, order_id)
    except Exception:
        logger.exception("Whop payment delivery failed for order %s", order_id)
        response.status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
        return {"status": "delivery_pending"}
    return {"status": "success"}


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
    return {"order_id": order_id, "status": "success"}
