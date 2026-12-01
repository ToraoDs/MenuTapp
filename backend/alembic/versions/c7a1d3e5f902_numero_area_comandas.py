"""numeracion de comandas por area y dia

Revision ID: c7a1d3e5f902
Revises: 9d0a5804d790
Create Date: 2026-11-30 22:00:00.000000
"""
from collections import defaultdict
from datetime import timezone
from typing import Sequence, Union
from zoneinfo import ZoneInfo

from alembic import op
import sqlalchemy as sa

from app.config import settings


revision: str = 'c7a1d3e5f902'
down_revision: Union[str, Sequence[str], None] = '9d0a5804d790'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('comandas', schema=None) as batch_op:
        batch_op.add_column(
            sa.Column('numero_area', sa.Integer(), nullable=False, server_default='0')
        )

    conexion = op.get_bind()
    zona = ZoneInfo(settings.app_timezone)
    filas = conexion.execute(
        sa.text('SELECT id, area, recibida_en FROM comandas ORDER BY recibida_en, id')
    ).fetchall()

    contadores = defaultdict(int)
    for fila in filas:
        recibida = fila.recibida_en
        if isinstance(recibida, str):
            from datetime import datetime
            recibida = datetime.fromisoformat(recibida)
        dia = recibida.replace(tzinfo=timezone.utc).astimezone(zona).date()
        clave = (fila.area, dia)
        contadores[clave] += 1
        conexion.execute(
            sa.text('UPDATE comandas SET numero_area = :n WHERE id = :id'),
            {'n': contadores[clave], 'id': fila.id},
        )


def downgrade() -> None:
    with op.batch_alter_table('comandas', schema=None) as batch_op:
        batch_op.drop_column('numero_area')
