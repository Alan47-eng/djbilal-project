"""Add genres and tempo metadata to tracks.

Revision ID: 20261208_0017
Revises: 20261204_0016
Create Date: 2026-12-08
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261208_0017"
down_revision: Union[str, None] = "20261204_0016"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "tracks",
        sa.Column("genres", sa.JSON(), server_default="[]", nullable=False),
    )
    op.add_column("tracks", sa.Column("tempo", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("tracks", "tempo")
    op.drop_column("tracks", "genres")
