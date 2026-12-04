"""Add Whop plan mappings and checkout webhook records.

Revision ID: 20261110_0013
Revises: 20261109_0012
Create Date: 2026-11-10
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261110_0013"
down_revision: Union[str, None] = "20261109_0012"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("tracks", sa.Column("whop_plan_id", sa.String(length=255), nullable=True))
    op.create_index("ix_tracks_whop_plan_id", "tracks", ["whop_plan_id"], unique=True)
    op.add_column("order_items", sa.Column("whop_plan_id", sa.String(length=255), nullable=True))
    op.add_column("orders", sa.Column("whop_payment_id", sa.String(length=255), nullable=True))
    op.create_index("ix_orders_whop_payment_id", "orders", ["whop_payment_id"], unique=True)
    op.create_table(
        "whop_webhook_events",
        sa.Column("id", sa.String(length=255), nullable=False),
        sa.Column("event", sa.String(length=100), nullable=False),
        sa.Column("payment_id", sa.String(length=255), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_whop_webhook_events_payment_id",
        "whop_webhook_events",
        ["payment_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_whop_webhook_events_payment_id", table_name="whop_webhook_events")
    op.drop_table("whop_webhook_events")
    op.drop_index("ix_orders_whop_payment_id", table_name="orders")
    op.drop_column("orders", "whop_payment_id")
    op.drop_column("order_items", "whop_plan_id")
    op.drop_index("ix_tracks_whop_plan_id", table_name="tracks")
    op.drop_column("tracks", "whop_plan_id")
