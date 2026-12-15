from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from .models import CartItem, Order, OrderItem, Purchase


async def deliver_order(session: AsyncSession, platform_order_id: str) -> None:
    async with session.begin():
        result = await session.execute(
            select(Order)
            .where(Order.platform_order_id == platform_order_id)
            .with_for_update()
        )
        order = result.scalar_one_or_none()
        if order is None or order.status == "success":
            return
        if order.status != "paid_pending_delivery":
            return

        items_result = await session.execute(
            select(OrderItem).where(OrderItem.order_id == order.id)
        )
        items = items_result.scalars().all()
        if not items:
            raise RuntimeError("A paid order has no mapped tracks")

        if order.user_id is not None:
            purchase_values = [
                {"user_id": order.user_id, "track_id": item.track_id}
                for item in items
            ]
            dialect_name = session.get_bind().dialect.name
            if dialect_name == "postgresql":
                insert_statement = postgresql_insert(Purchase).values(purchase_values)
            elif dialect_name == "sqlite":
                insert_statement = sqlite_insert(Purchase).values(purchase_values)
            else:
                raise RuntimeError(
                    f"Idempotent purchase insertion is unsupported for {dialect_name}"
                )
            await session.execute(
                insert_statement.on_conflict_do_nothing(
                    index_elements=[Purchase.user_id, Purchase.track_id]
                )
            )
            await session.execute(
                delete(CartItem).where(
                    CartItem.user_id == order.user_id,
                    CartItem.track_id.in_([item.track_id for item in items]),
                )
            )
        order.status = "success"
        order.delivered_at = func.now()
