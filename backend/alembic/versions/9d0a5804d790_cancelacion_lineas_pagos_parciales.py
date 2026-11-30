"""cancelacion de lineas y pagos parciales

Revision ID: 9d0a5804d790
Revises: 4fd0f02ee3bb
Create Date: 2026-11-27 21:49:00.000000

Reconstruida a partir del esquema real de backend/pdv.db para reconciliar la
base de datos con el historial de Alembic.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '9d0a5804d790'
down_revision: Union[str, Sequence[str], None] = '4fd0f02ee3bb'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


CONVENCION_NOMBRES = {"uq": "uq_%(table_name)s_%(column_0_name)s"}


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('lineas_pedido', schema=None) as batch_op:
        batch_op.add_column(sa.Column('cancelada_en', sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column('cancelada_por_id', sa.Integer(), nullable=True))
        batch_op.add_column(
            sa.Column(
                'motivo_cancelacion',
                sa.String(length=500),
                nullable=False,
                server_default=sa.text("''"),
            )
        )
        batch_op.create_foreign_key(
            'fk_lineas_pedido_cancelada_por_usuario',
            'usuarios',
            ['cancelada_por_id'],
            ['id'],
        )

    with op.batch_alter_table(
        'pagos', schema=None, naming_convention=CONVENCION_NOMBRES
    ) as batch_op:
        batch_op.add_column(
            sa.Column(
                'monto',
                sa.Integer(),
                nullable=False,
                server_default=sa.text('0'),
            )
        )
        batch_op.drop_constraint('uq_pagos_cuenta_id', type_='unique')

    op.execute("UPDATE pagos SET monto = valor - cambio")


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table(
        'pagos', schema=None, naming_convention=CONVENCION_NOMBRES
    ) as batch_op:
        batch_op.create_unique_constraint('uq_pagos_cuenta_id', ['cuenta_id'])
        batch_op.drop_column('monto')

    with op.batch_alter_table('lineas_pedido', schema=None) as batch_op:
        batch_op.drop_constraint(
            'fk_lineas_pedido_cancelada_por_usuario', type_='foreignkey'
        )
        batch_op.drop_column('motivo_cancelacion')
        batch_op.drop_column('cancelada_por_id')
        batch_op.drop_column('cancelada_en')
