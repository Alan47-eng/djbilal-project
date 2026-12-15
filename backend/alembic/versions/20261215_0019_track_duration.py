"""Store the full track duration.

Revision ID: 20261215_0019
Revises: 20261209_0018
Create Date: 2026-12-15
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261215_0019"
down_revision: Union[str, None] = "20261209_0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("tracks", sa.Column("duration", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("tracks", "duration")
