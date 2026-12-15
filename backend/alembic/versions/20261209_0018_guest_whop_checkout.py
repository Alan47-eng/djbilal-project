"""Support guest Whop checkout and email delivery.

Revision ID: 20261209_0018
Revises: 20261208_0017
Create Date: 2026-12-09
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261209_0018"
down_revision: Union[str, None] = "20261208_0017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("orders") as batch_op:
        batch_op.alter_column(
            "user_id",
            existing_type=sa.Integer(),
            existing_nullable=False,
            nullable=True,
        )
    op.add_column("orders", sa.Column("guest_email", sa.String(length=255), nullable=True))
    op.add_column(
        "orders",
        sa.Column("guest_email_sent_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    has_guest_orders = op.get_bind().execute(
        sa.text("SELECT 1 FROM orders WHERE user_id IS NULL LIMIT 1")
    ).first()
    if has_guest_orders:
        raise RuntimeError(
            "Cannot downgrade while guest Whop orders exist; their account owner "
            "cannot be restored automatically."
        )
    op.drop_column("orders", "guest_email_sent_at")
    op.drop_column("orders", "guest_email")
    with op.batch_alter_table("orders") as batch_op:
        batch_op.alter_column(
            "user_id",
            existing_type=sa.Integer(),
            existing_nullable=True,
            nullable=False,
        )
