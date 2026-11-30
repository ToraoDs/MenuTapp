def _pedido(client, auth, buscar, mesa, nombres, confirmar=True, mesero="mesero1"):
    lineas = [{"producto_id": buscar(nombre)["id"]} for nombre in nombres]
    creado = client.post(
        "/api/pedidos",
        headers=auth(mesero),
        json={"mesa_numero": mesa, "lineas": lineas},
    )
    assert creado.status_code == 201, creado.text
    pedido = creado.json()
    if confirmar:
        respuesta = client.post(
            f"/api/pedidos/{pedido['id']}/confirmar", headers=auth(mesero)
        )
        assert respuesta.status_code == 200, respuesta.text
        pedido = respuesta.json()
    return pedido


def _mesa(client, auth, numero):
    mesas = client.get("/api/mesas", headers=auth("mesero1")).json()
    return next(m for m in mesas if m["numero"] == numero)


def test_pagos_parciales_y_mixtos(client, auth, buscar):
    pedido = _pedido(client, auth, buscar, 20, ["Frijolada", "Chorizo"])
    total = pedido["total"]
    cuenta_id = pedido["cuenta_id"]

    exceso = client.post(
        f"/api/cuentas/{cuenta_id}/pagar",
        headers=auth("cajera"),
        json={"metodo": "TARJETA", "valor": total + 1000},
    )
    assert exceso.status_code == 422

    primero = client.post(
        f"/api/cuentas/{cuenta_id}/pagar",
        headers=auth("cajera"),
        json={"metodo": "TARJETA", "valor": 10000},
    )
    assert primero.status_code == 201, primero.text
    assert primero.json()["pagado"] == 10000
    assert primero.json()["saldo"] == total - 10000

    cuenta = client.get(f"/api/cuentas/{cuenta_id}", headers=auth("cajera")).json()
    assert cuenta["estado"] == "ABIERTA"
    assert cuenta["saldo"] == total - 10000
    assert _mesa(client, auth, 20)["ocupada"] is True

    saldo = total - 10000
    final = client.post(
        f"/api/cuentas/{cuenta_id}/pagar",
        headers=auth("cajera"),
        json={"metodo": "EFECTIVO", "valor": saldo + 5000},
    )
    assert final.status_code == 201, final.text
    recibo = final.json()
    assert recibo["saldo"] == 0
    assert recibo["pagado"] == total
    assert recibo["cambio"] == 5000
    assert recibo["metodo"] == "MIXTO"
    assert len(recibo["pagos"]) == 2

    cuenta = client.get(f"/api/cuentas/{cuenta_id}", headers=auth("cajera")).json()
    assert cuenta["estado"] == "PAGADA"
    assert _mesa(client, auth, 20)["ocupada"] is False

    otra = client.post(
        f"/api/cuentas/{cuenta_id}/pagar",
        headers=auth("cajera"),
        json={"metodo": "EFECTIVO", "valor": 1000},
    )
    assert otra.status_code == 422


def test_cancelar_plato_por_rol(client, auth, buscar):
    borrador = _pedido(
        client, auth, buscar, 21, ["Frijolada", "Chorizo"], confirmar=False
    )
    primera, segunda = borrador["lineas"]

    ajeno = client.delete(
        f"/api/pedidos/{borrador['id']}/lineas/{primera['id']}",
        headers=auth("mesero2"),
    )
    assert ajeno.status_code == 403

    propio = client.delete(
        f"/api/pedidos/{borrador['id']}/lineas/{primera['id']}",
        headers=auth("mesero1"),
    )
    assert propio.status_code == 200, propio.text
    assert [linea["id"] for linea in propio.json()["lineas"]] == [segunda["id"]]

    client.post(f"/api/pedidos/{borrador['id']}/confirmar", headers=auth("mesero1"))
    enviado = client.delete(
        f"/api/pedidos/{borrador['id']}/lineas/{segunda['id']}",
        headers=auth("mesero1"),
    )
    assert enviado.status_code == 403

    sin_permiso = client.delete(
        f"/api/pedidos/{borrador['id']}/lineas/{segunda['id']}",
        headers=auth("parrilla"),
    )
    assert sin_permiso.status_code == 403

    pedido = _pedido(client, auth, buscar, 21, ["Frijolada", "Chorizo"])
    quitada = pedido["lineas"][0]
    caja = client.delete(
        f"/api/pedidos/{pedido['id']}/lineas/{quitada['id']}",
        params={"motivo": "Error de digitación"},
        headers=auth("cajera"),
    )
    assert caja.status_code == 200, caja.text
    datos = caja.json()
    cancelada = next(l for l in datos["lineas"] if l["id"] == quitada["id"])
    assert cancelada["activa"] is False
    assert cancelada["motivo_cancelacion"] == "Error de digitación"
    assert datos["total"] == pedido["total"] - quitada["subtotal"]

    repetida = client.delete(
        f"/api/pedidos/{pedido['id']}/lineas/{quitada['id']}",
        headers=auth("cajera"),
    )
    assert repetida.status_code == 422


def test_cancelar_ultimo_plato_libera_la_mesa(client, auth, buscar):
    pedido = _pedido(client, auth, buscar, 22, ["Chorizo"])
    assert _mesa(client, auth, 22)["ocupada"] is True

    respuesta = client.delete(
        f"/api/pedidos/{pedido['id']}/lineas/{pedido['lineas'][0]['id']}",
        params={"motivo": "Cliente se fue"},
        headers=auth("cajera"),
    )
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["estado"] == "CANCELADO"
    assert _mesa(client, auth, 22)["ocupada"] is False

    cuenta = client.get(
        f"/api/cuentas/{pedido['cuenta_id']}", headers=auth("cajera")
    ).json()
    assert cuenta["estado"] == "CANCELADA"


def test_cancelar_pedido_libera_la_mesa(client, auth, buscar):
    pedido = _pedido(client, auth, buscar, 25, ["Chorizo"], confirmar=False)
    assert _mesa(client, auth, 25)["ocupada"] is True
    respuesta = client.delete(f"/api/pedidos/{pedido['id']}", headers=auth("mesero1"))
    assert respuesta.status_code == 204
    assert _mesa(client, auth, 25)["ocupada"] is False


def test_no_se_cancela_con_pagos_registrados(client, auth, buscar):
    pedido = _pedido(client, auth, buscar, 23, ["Frijolada", "Chorizo"])
    pago = client.post(
        f"/api/cuentas/{pedido['cuenta_id']}/pagar",
        headers=auth("cajera"),
        json={"metodo": "EFECTIVO", "valor": 5000},
    )
    assert pago.status_code == 201

    linea = client.delete(
        f"/api/pedidos/{pedido['id']}/lineas/{pedido['lineas'][0]['id']}",
        headers=auth("cajera"),
    )
    assert linea.status_code == 422

    completo = client.delete(f"/api/pedidos/{pedido['id']}", headers=auth("admin"))
    assert completo.status_code == 422


def test_reportes_detalle_y_cancelaciones(client, auth, buscar):
    pedido = _pedido(client, auth, buscar, 24, ["Frijolada", "Chorizo"])
    quitada, restante = pedido["lineas"]
    client.delete(
        f"/api/pedidos/{pedido['id']}/lineas/{quitada['id']}",
        params={"motivo": "Cliente se arrepintió"},
        headers=auth("cajera"),
    )
    total = restante["subtotal"]
    pago = client.post(
        f"/api/cuentas/{pedido['cuenta_id']}/pagar",
        headers=auth("cajera"),
        json={"metodo": "EFECTIVO", "valor": total},
    )
    assert pago.status_code == 201, pago.text

    detalle = client.get("/api/reportes/ventas/detalle", headers=auth("cajera"))
    assert detalle.status_code == 200
    fila = next(p for p in detalle.json()["pedidos"] if p["pedido_id"] == pedido["id"])
    assert fila["total"] == total
    assert [l["nombre"] for l in fila["lineas"]] == [restante["nombre"]]
    assert fila["pagos"][0]["metodo"] == "EFECTIVO"

    cancelaciones = client.get("/api/reportes/cancelaciones", headers=auth("admin"))
    assert cancelaciones.status_code == 200
    grupo = next(
        p for p in cancelaciones.json()["pedidos"] if p["pedido_id"] == pedido["id"]
    )
    assert grupo["pedido_cancelado"] is False
    assert grupo["platos"][0]["motivo"] == "Cliente se arrepintió"
    assert grupo["platos"][0]["cancelada_por"]
    assert grupo["total_cancelado"] == quitada["subtotal"]

    prohibido = client.get("/api/reportes/cancelaciones", headers=auth("mesero1"))
    assert prohibido.status_code == 403
