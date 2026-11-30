from app.models import Rol
from app.routers.eventos import _visible, eventos


def test_eventos_autentica_con_token_sse(client, auth):
    respuesta = client.post("/api/auth/eventos-token", headers=auth("mesero1"))
    assert respuesta.status_code == 200, respuesta.text
    flujo = eventos(respuesta.json()["token"])
    assert flujo.media_type == "text/event-stream"


def test_visibilidad_de_cancelaciones_y_pagos_parciales():
    assert _visible({"tipo": "linea_cancelada"}, Rol.ENCARGADO_AREA, None, 1)
    assert _visible({"tipo": "pedido_cancelado"}, Rol.PATINADOR, None, 1)
    assert _visible({"tipo": "pago_parcial"}, Rol.CAJERA, None, 1)
    assert _visible({"tipo": "cuenta_cancelada"}, Rol.CAJERA, None, 1)
    assert _visible({"tipo": "linea_cancelada", "mesero_id": 1}, Rol.MESERO, None, 1)
    assert not _visible({"tipo": "linea_cancelada", "mesero_id": 2}, Rol.MESERO, None, 1)
    assert not _visible({"tipo": "pago_parcial"}, Rol.MESERO, None, 1)
    assert _visible({"tipo": "cuenta_pagada"}, Rol.MESERO, None, 1)
