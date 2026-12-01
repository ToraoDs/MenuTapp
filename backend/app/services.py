import logging
from collections import Counter
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import settings
from .events import evento_bus
from .impresion import imprimir_ajuste, imprimir_comanda
from .models import (
    AreaPreparacion,
    Comanda,
    Cuenta,
    EstadoComanda,
    EstadoCuenta,
    LineaPedido,
    Mesa,
    MetodoPago,
    Opcion,
    Pago,
    Pedido,
    Producto,
    Usuario,
    utcnow,
)
from .schemas import LineaIn

logger = logging.getLogger(__name__)

ZONA = ZoneInfo(settings.app_timezone)


class DomainError(Exception):
    pass


def rango_dia_local(referencia: datetime | None = None) -> tuple[datetime, datetime]:
    referencia = referencia or utcnow()
    local = referencia.replace(tzinfo=timezone.utc).astimezone(ZONA)
    inicio_local = local.replace(hour=0, minute=0, second=0, microsecond=0)
    fin_local = inicio_local + timedelta(days=1)
    inicio = inicio_local.astimezone(timezone.utc).replace(tzinfo=None)
    fin = fin_local.astimezone(timezone.utc).replace(tzinfo=None)
    return inicio, fin


def siguiente_numero_area(
    db: Session, area: AreaPreparacion, referencia: datetime | None = None
) -> int:
    inicio, fin = rango_dia_local(referencia)
    maximo = db.scalar(
        select(func.max(Comanda.numero_area)).where(
            Comanda.area == area,
            Comanda.recibida_en >= inicio,
            Comanda.recibida_en < fin,
        )
    )
    return (maximo or 0) + 1


def _publicar(tipo: str, **datos) -> None:
    evento_bus.publicar({"tipo": tipo, **datos})


def _cerrar_cuenta_si_vacia(db: Session, cuenta: Cuenta) -> bool:
    """Cierra la cuenta y libera la mesa cuando ya no quedan pedidos activos."""
    if cuenta.estado != EstadoCuenta.ABIERTA:
        return False
    if any(pedido.cancelado_en is None for pedido in cuenta.pedidos):
        return False

    cuenta.estado = EstadoCuenta.CANCELADA
    cuenta.cerrada_en = utcnow()
    cuenta.total_cobrado = sum(pago.monto for pago in cuenta.pagos)
    db.flush()
    _publicar(
        "cuenta_cancelada",
        cuenta_id=cuenta.id,
        mesa_numero=cuenta.mesa_numero,
        total=cuenta.total_cobrado,
    )
    return True


def construir_linea(db: Session, data: LineaIn) -> LineaPedido:
    if data.producto_id is None:
        return LineaPedido(
            producto_id=None,
            nombre=(data.nombre or "").strip(),
            cantidad=data.cantidad,
            precio_unitario=data.precio_unitario,
            observacion=data.observacion.strip(),
            opciones=[],
            area=data.area,
        )

    producto = db.get(Producto, data.producto_id)
    if producto is None or not producto.activo:
        raise DomainError(f"El producto {data.producto_id} no existe o está inactivo")
    if producto.categoria is None or not producto.categoria.activo:
        raise DomainError("La categoría del producto está inactiva")

    grupos = {grupo.id: grupo for grupo in producto.grupos if grupo.activo}
    disponibles: dict[int, Opcion] = {
        opcion.id: opcion
        for grupo in grupos.values()
        for opcion in grupo.opciones
        if opcion.activo
    }

    if len(set(data.opcion_ids)) != len(data.opcion_ids):
        raise DomainError("No se puede repetir una opción")

    elegidas: list[Opcion] = []
    for opcion_id in data.opcion_ids:
        opcion = disponibles.get(opcion_id)
        if opcion is None:
            raise DomainError(
                f"La opción {opcion_id} no corresponde a «{producto.nombre}»"
            )
        elegidas.append(opcion)

    por_grupo = Counter(opcion.grupo_id for opcion in elegidas)
    for grupo_id, cantidad in por_grupo.items():
        grupo = grupos[grupo_id]
        if cantidad > grupo.max_opciones:
            raise DomainError(
                f"«{grupo.titulo}» permite máximo {grupo.max_opciones} opción(es)"
            )

    return LineaPedido(
        producto_id=producto.id,
        nombre=producto.nombre,
        cantidad=data.cantidad,
        precio_unitario=producto.precio + sum(opcion.precio for opcion in elegidas),
        observacion=data.observacion.strip(),
        opciones=[opcion.nombre for opcion in elegidas],
        area=producto.categoria.area,
    )


def obtener_o_crear_cuenta(db: Session, mesa: Mesa) -> Cuenta:
    cuenta = db.scalar(
        select(Cuenta).where(
            Cuenta.mesa_id == mesa.id, Cuenta.estado == EstadoCuenta.ABIERTA
        )
    )
    if cuenta is None:
        cuenta = Cuenta(mesa=mesa)
        db.add(cuenta)
        db.flush()
    return cuenta


def crear_pedido(db: Session, data, mesero: Usuario) -> Pedido:
    mesa = db.scalar(select(Mesa).where(Mesa.numero == data.mesa_numero))
    if mesa is None or not mesa.activa:
        raise DomainError(f"La mesa {data.mesa_numero} no existe o está inactiva")

    lineas = [construir_linea(db, linea) for linea in data.lineas]
    cuenta = obtener_o_crear_cuenta(db, mesa)
    pedido = Pedido(cuenta=cuenta, mesero=mesero, lineas=lineas)
    db.add(pedido)
    db.commit()
    db.refresh(pedido)
    _publicar(
        "pedido_creado",
        pedido_id=pedido.id,
        cuenta_id=cuenta.id,
        mesa_numero=mesa.numero,
        mesero_id=mesero.id,
    )
    return pedido


def puede_modificarse(pedido: Pedido) -> bool:
    if pedido.cancelado_en is not None:
        return False
    if pedido.cuenta.estado != EstadoCuenta.ABIERTA:
        return False
    return not pedido.comandas or all(
        comanda.estado == EstadoComanda.PENDIENTE for comanda in pedido.comandas
    )


def confirmar_pedido(db: Session, pedido: Pedido) -> Pedido:
    if pedido.cancelado_en is not None:
        raise DomainError("No se puede confirmar un pedido cancelado")
    if pedido.cuenta.estado != EstadoCuenta.ABIERTA:
        raise DomainError("La cuenta ya está cerrada")
    if pedido.comandas:
        raise DomainError("El pedido ya fue confirmado")
    if not any(linea.activa for linea in pedido.lineas):
        raise DomainError("El pedido no tiene líneas")

    por_area: dict[AreaPreparacion, list[LineaPedido]] = {}
    for linea in pedido.lineas:
        if linea.activa:
            por_area.setdefault(linea.area, []).append(linea)

    ahora = utcnow()
    for area, lineas in por_area.items():
        comanda = Comanda(
            pedido=pedido,
            area=area,
            numero_area=siguiente_numero_area(db, area, ahora),
            estado=EstadoComanda.PENDIENTE,
            recibida_en=ahora,
        )
        for linea in lineas:
            linea.comanda = comanda
        db.add(comanda)

    db.commit()
    db.refresh(pedido)

    for comanda in pedido.comandas:
        try:
            imprimir_comanda(comanda)
            _publicar(
                "comanda_impresa",
                comanda_id=comanda.id,
                area=comanda.area.value,
                archivo=comanda.archivo_impresion,
                mesero_id=pedido.mesero_id,
            )
        except OSError:
            logger.exception("No se pudo imprimir la comanda %s", comanda.id)
    db.commit()

    _publicar(
        "pedido_confirmado",
        pedido_id=pedido.id,
        cuenta_id=pedido.cuenta_id,
        mesa_numero=pedido.mesa_numero,
        mesero_id=pedido.mesero_id,
    )
    for comanda in pedido.comandas:
        _publicar(
            "comanda_creada",
            comanda_id=comanda.id,
            numero_area=comanda.numero_area,
            pedido_id=pedido.id,
            area=comanda.area.value,
            mesa_numero=pedido.mesa_numero,
            estado=comanda.estado.value,
            mesero_id=pedido.mesero_id,
        )
    db.refresh(pedido)
    return pedido


def reemplazar_lineas(db: Session, pedido: Pedido, lineas: list[LineaIn]) -> Pedido:
    if pedido.cancelado_en is not None:
        raise DomainError("No se puede modificar un pedido cancelado")
    if pedido.cuenta.estado != EstadoCuenta.ABIERTA:
        raise DomainError("No se puede modificar un pedido de una cuenta pagada")
    if pedido.cuenta.pagos:
        raise DomainError("La cuenta ya tiene pagos registrados; no se puede modificar el pedido")
    pedido.comandas.clear()
    pedido.lineas.clear()
    db.flush()
    pedido.lineas = [construir_linea(db, linea) for linea in lineas]
    db.commit()
    db.refresh(pedido)
    return pedido


def _validar_sin_pagos(cuenta: Cuenta) -> None:
    if cuenta.pagos:
        raise DomainError(
            "La cuenta ya tiene pagos registrados; no se pueden cancelar pedidos ni platos"
        )


def cancelar_pedido(
    db: Session, pedido: Pedido, usuario: Usuario, motivo: str = ""
) -> None:
    if pedido.cancelado_en is not None:
        raise DomainError("El pedido ya está cancelado")
    if pedido.cuenta.estado != EstadoCuenta.ABIERTA:
        raise DomainError("No se puede cancelar un pedido de una cuenta pagada")
    _validar_sin_pagos(pedido.cuenta)

    motivo = motivo.strip()
    pedido.cancelado_en = utcnow()
    pedido.cancelado_por_id = usuario.id
    pedido.motivo_cancelacion = motivo

    for linea in pedido.lineas:
        if linea.cancelada_en is None:
            linea.cancelada_en = pedido.cancelado_en
            linea.cancelada_por_id = usuario.id
            linea.motivo_cancelacion = motivo
    for comanda in pedido.comandas:
        if comanda.estado != EstadoComanda.ENTREGADO:
            comanda.estado = EstadoComanda.CANCELADA

    _cerrar_cuenta_si_vacia(db, pedido.cuenta)
    db.commit()
    _publicar(
        "pedido_cancelado",
        pedido_id=pedido.id,
        cuenta_id=pedido.cuenta_id,
        mesa_numero=pedido.mesa_numero,
        mesero_id=pedido.mesero_id,
        cancelado_por_id=usuario.id,
    )


def actualizar_cantidad_linea(
    db: Session, linea: LineaPedido, cantidad: int, usuario: Usuario
) -> Pedido:
    pedido = linea.pedido
    if pedido.cancelado_en is not None:
        raise DomainError("El pedido está cancelado")
    if pedido.cuenta.estado != EstadoCuenta.ABIERTA:
        raise DomainError("No se puede modificar una línea de una cuenta cerrada")
    if linea.cancelada_en is not None:
        raise DomainError("La línea está cancelada")
    if pedido.cuenta.pagos:
        raise DomainError(
            "La cuenta ya tiene pagos registrados; no se pueden cambiar cantidades"
        )
    comanda = linea.comanda
    if comanda is not None and comanda.estado == EstadoComanda.CANCELADA:
        raise DomainError("La comanda de esta línea está cancelada")

    anterior = linea.cantidad
    if cantidad == anterior:
        return pedido

    linea.cantidad = cantidad
    db.commit()
    db.refresh(pedido)

    if comanda is not None:
        if comanda.estado != EstadoComanda.ENTREGADO:
            try:
                imprimir_ajuste(comanda, linea, anterior, cantidad)
            except OSError:
                logger.exception("No se pudo imprimir el ajuste de la comanda %s", comanda.id)
        _publicar(
            "linea_actualizada",
            linea_id=linea.id,
            pedido_id=pedido.id,
            cuenta_id=pedido.cuenta_id,
            comanda_id=comanda.id,
            area=comanda.area.value,
            mesa_numero=pedido.mesa_numero,
            mesero_id=pedido.mesero_id,
            cantidad_anterior=anterior,
            cantidad=cantidad,
            actualizado_por_id=usuario.id,
        )
    else:
        _publicar(
            "linea_actualizada",
            linea_id=linea.id,
            pedido_id=pedido.id,
            cuenta_id=pedido.cuenta_id,
            mesa_numero=pedido.mesa_numero,
            mesero_id=pedido.mesero_id,
            cantidad_anterior=anterior,
            cantidad=cantidad,
            actualizado_por_id=usuario.id,
        )
    return pedido


def cancelar_linea(
    db: Session, linea: LineaPedido, usuario: Usuario, motivo: str = ""
) -> Pedido:
    pedido = linea.pedido
    if pedido.cancelado_en is not None:
        raise DomainError("El pedido está cancelado")
    if pedido.cuenta.estado != EstadoCuenta.ABIERTA:
        raise DomainError("No se puede cancelar una línea de una cuenta cerrada")
    if linea.cancelada_en is not None:
        raise DomainError("La línea ya está cancelada")
    _validar_sin_pagos(pedido.cuenta)

    motivo = motivo.strip()

    if not pedido.comandas:
        pedido.lineas.remove(linea)
        db.flush()
        if not pedido.lineas:
            pedido.cancelado_en = utcnow()
            pedido.cancelado_por_id = usuario.id
            pedido.motivo_cancelacion = motivo or "Pedido vacío"
        _cerrar_cuenta_si_vacia(db, pedido.cuenta)
        db.commit()
        db.refresh(pedido)
        return pedido

    linea.cancelada_en = utcnow()
    linea.cancelada_por_id = usuario.id
    linea.motivo_cancelacion = motivo

    if linea.comanda is not None and not any(
        otra.activa for otra in linea.comanda.lineas
    ):
        linea.comanda.estado = EstadoComanda.CANCELADA

    if not any(otra.activa for otra in pedido.lineas):
        pedido.cancelado_en = utcnow()
        pedido.cancelado_por_id = usuario.id
        pedido.motivo_cancelacion = motivo or "Todas las líneas fueron canceladas"
        for comanda in pedido.comandas:
            if comanda.estado != EstadoComanda.ENTREGADO:
                comanda.estado = EstadoComanda.CANCELADA

    _cerrar_cuenta_si_vacia(db, pedido.cuenta)
    db.commit()
    db.refresh(pedido)

    _publicar(
        "linea_cancelada",
        linea_id=linea.id,
        pedido_id=pedido.id,
        comanda_id=linea.comanda_id,
        cuenta_id=pedido.cuenta_id,
        mesa_numero=pedido.mesa_numero,
        mesero_id=pedido.mesero_id,
        cancelado_por_id=usuario.id,
        motivo=motivo,
    )
    if pedido.cancelado_en is not None:
        _publicar(
            "pedido_cancelado",
            pedido_id=pedido.id,
            cuenta_id=pedido.cuenta_id,
            mesa_numero=pedido.mesa_numero,
            mesero_id=pedido.mesero_id,
            cancelado_por_id=usuario.id,
        )
    return pedido


def cambiar_estado_comanda(
    db: Session, comanda: Comanda, nuevo: EstadoComanda
) -> Comanda:
    if comanda.pedido.cancelado_en is not None:
        raise DomainError("La comanda pertenece a un pedido cancelado")
    if comanda.estado == EstadoComanda.CANCELADA:
        raise DomainError("La comanda está cancelada")

    transiciones = {
        EstadoComanda.PENDIENTE: {EstadoComanda.EN_PREPARACION},
        EstadoComanda.EN_PREPARACION: {EstadoComanda.LISTO},
        EstadoComanda.LISTO: {EstadoComanda.ENTREGADO},
        EstadoComanda.ENTREGADO: set(),
        EstadoComanda.CANCELADA: set(),
    }
    if nuevo not in transiciones[comanda.estado]:
        raise DomainError(
            f"No se puede pasar de {comanda.estado.value} a {nuevo.value}"
        )

    comanda.estado = nuevo
    if nuevo == EstadoComanda.EN_PREPARACION:
        comanda.en_preparacion_en = utcnow()
    if nuevo == EstadoComanda.LISTO:
        comanda.lista_en = utcnow()
    if nuevo == EstadoComanda.ENTREGADO:
        comanda.entregada_en = utcnow()
    db.commit()
    db.refresh(comanda)

    _publicar(
        "comanda_estado",
        comanda_id=comanda.id,
        pedido_id=comanda.pedido_id,
        area=comanda.area.value,
        estado=comanda.estado.value,
        mesa_numero=comanda.mesa_numero,
        mesero_id=comanda.pedido.mesero_id,
    )
    if nuevo == EstadoComanda.ENTREGADO:
        _publicar(
            "comanda_entregada",
            comanda_id=comanda.id,
            pedido_id=comanda.pedido_id,
            area=comanda.area.value,
            mesa_numero=comanda.mesa_numero,
            mesero_id=comanda.pedido.mesero_id,
        )
    return comanda


def enviar_cuenta_a_caja(db: Session, cuenta: Cuenta) -> Cuenta:
    if cuenta.estado != EstadoCuenta.ABIERTA:
        raise DomainError("La cuenta ya está cerrada")

    activos = [pedido for pedido in cuenta.pedidos if pedido.cancelado_en is None]
    if not activos:
        raise DomainError("La cuenta no tiene pedidos")
    if any(not pedido.confirmado for pedido in activos):
        raise DomainError("Hay pedidos sin confirmar en la mesa")

    if cuenta.enviada_caja_en is None:
        cuenta.enviada_caja_en = utcnow()
        db.commit()
        db.refresh(cuenta)
        _publicar(
            "cuenta_enviada_caja",
            cuenta_id=cuenta.id,
            mesa_numero=cuenta.mesa_numero,
            total=cuenta.total,
        )
    return cuenta


def registrar_pago(
    db: Session, cuenta: Cuenta, metodo: MetodoPago, valor: int
) -> Pago:
    if cuenta.estado != EstadoCuenta.ABIERTA:
        raise DomainError("La cuenta ya está cerrada")
    if metodo == MetodoPago.MIXTO:
        raise DomainError(
            "MIXTO describe un recibo con varios medios; registra cada pago por separado"
        )
    if valor <= 0:
        raise DomainError("El valor recibido debe ser mayor que cero")

    activos = [pedido for pedido in cuenta.pedidos if pedido.cancelado_en is None]
    if not activos:
        raise DomainError("La cuenta no tiene productos")
    if any(not pedido.confirmado for pedido in activos):
        raise DomainError("Hay pedidos sin confirmar en la mesa")

    total = sum(pedido.total for pedido in activos)
    if total <= 0:
        raise DomainError("La cuenta no tiene productos")

    pagado_previo = sum(pago.monto for pago in cuenta.pagos)
    saldo = total - pagado_previo
    if saldo <= 0:
        raise DomainError("La cuenta ya está pagada")

    if metodo == MetodoPago.EFECTIVO:
        monto = min(valor, saldo)
        cambio = max(valor - saldo, 0)
    else:
        if valor > saldo:
            raise DomainError(
                f"El valor excede el saldo pendiente ({saldo}); solo el efectivo admite cambio"
            )
        monto = valor
        cambio = 0

    numero_recibo = f"REC-{cuenta.id:06d}"
    if cuenta.pagos:
        numero_recibo = f"{numero_recibo}-{len(cuenta.pagos) + 1}"

    pago = Pago(
        cuenta=cuenta,
        metodo=metodo,
        valor=valor,
        monto=monto,
        cambio=cambio,
        numero_recibo=numero_recibo,
    )
    db.add(pago)
    db.flush()

    pagado = pagado_previo + monto
    if pagado >= total:
        cuenta.estado = EstadoCuenta.PAGADA
        cuenta.cerrada_en = utcnow()
        cuenta.total_cobrado = total

    db.commit()
    db.refresh(pago)

    if cuenta.estado == EstadoCuenta.PAGADA:
        _publicar(
            "cuenta_pagada",
            cuenta_id=cuenta.id,
            mesa_numero=cuenta.mesa_numero,
            total=total,
            metodo=metodo.value,
            numero_recibo=pago.numero_recibo,
        )
    else:
        _publicar(
            "pago_parcial",
            cuenta_id=cuenta.id,
            mesa_numero=cuenta.mesa_numero,
            total=total,
            monto=monto,
            pagado=pagado,
            saldo=max(total - pagado, 0),
            metodo=metodo.value,
            numero_recibo=pago.numero_recibo,
        )
    return pago
