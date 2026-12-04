"""Remove the legacy Shopier schema while retaining Whop checkout.

Revision ID: 20261204_0014
Revises: 20261110_0013
Create Date: 2026-12-04
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261204_0014"
down_revision: Union[str, None] = "20261110_0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index(
        "ix_shopier_webhook_events_shopier_order_id",
        table_name="shopier_webhook_events",
    )
    op.drop_table("shopier_webhook_events")
    op.drop_index("ix_tracks_shopier_product_id", table_name="tracks")
    with op.batch_alter_table("tracks") as batch_op:
        batch_op.drop_column("shopier_product_url")
        batch_op.drop_column("shopier_product_id")
    with op.batch_alter_table("orders") as batch_op:
        batch_op.drop_constraint("uq_orders_shopier_payment_id", type_="unique")
        batch_op.drop_column("shopier_payment_id")


def downgrade() -> None:
    with op.batch_alter_table("orders") as batch_op:
        batch_op.add_column(sa.Column("shopier_payment_id", sa.String(length=255), nullable=True))
        batch_op.create_unique_constraint(
            "uq_orders_shopier_payment_id", ["shopier_payment_id"]
        )
    with op.batch_alter_table("tracks") as batch_op:
        batch_op.add_column(sa.Column("shopier_product_id", sa.String(length=255), nullable=True))
        batch_op.add_column(sa.Column("shopier_product_url", sa.String(length=1024), nullable=True))
    op.create_index(
        "ix_tracks_shopier_product_id",
        "tracks",
        ["shopier_product_id"],
        unique=True,
    )
    op.create_table(
        "shopier_webhook_events",
        sa.Column("id", sa.String(length=255), nullable=False),
        sa.Column("event", sa.String(length=100), nullable=False),
        sa.Column("shopier_order_id", sa.String(length=255), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_shopier_webhook_events_shopier_order_id",
        "shopier_webhook_events",
        ["shopier_order_id"],
        unique=False,
    )
