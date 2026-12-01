import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from .config import settings
from .models import Comanda, Cuenta, LineaPedido, MetodoPago, utcnow

logger = logging.getLogger(__name__)

NOMBRE_RESTAURANTE = "VARCINO: PARRILLA Y SOPAS"
ANCHO = 42
ZONA = ZoneInfo(settings.app_timezone)


def generar_ticket(comanda: Comanda) -> str:
    pedido = comanda.pedido
    recibida = comanda.recibida_en.strftime("%Y-%m-%d %H:%M:%S")
    lineas = [
        "=" * 42,
        NOMBRE_RESTAURANTE.center(42),
        "=" * 42,
        f"Comanda: {comanda.numero_area:03d}".ljust(28) + f"Área: {comanda.area.value}",
        f"Cuenta: {pedido.cuenta_id}".ljust(28) + f"Mesa: {pedido.mesa_numero}",
        f"Pedido: {pedido.id}",
        f"Mesero: {pedido.mesero.nombre}",
        f"Recibida: {recibida}",
        "-" * 42,
    ]
    activas = [linea for linea in comanda.lineas if linea.activa]
    for linea in activas:
        lineas.append(f"{linea.cantidad} x {linea.nombre}")
        for opcion in linea.opciones:
            lineas.append(f"   Opción: {opcion}")
        if linea.observacion:
            lineas.append(f"   Obs: {linea.observacion}")
    lineas.extend(
        [
            "-" * 42,
            f"Total ítems: {sum(linea.cantidad for linea in activas)}",
            "=" * 42,
            "",
        ]
    )
    return "\n".join(lineas)


def _ruta_ticket(comanda: Comanda) -> Path:
    ahora = datetime.now(timezone.utc)
    carpeta = settings.print_dir / comanda.area.value / ahora.strftime("%Y-%m-%d")
    nombre = (
        f"comanda-{comanda.id:06d}-"
        f"{ahora.strftime('%Y%m%d-%H%M%S-%f')}.txt"
    )
    return carpeta / nombre


def imprimir_comanda(comanda: Comanda) -> Path | None:
    ticket = generar_ticket(comanda)
    modo = settings.print_mode

    if modo in {"none", "off", "disabled"}:
        comanda.impresa_en = utcnow()
        return None

    if modo in {"console", "consola"}:
        print(ticket)
        comanda.impresa_en = utcnow()
        return None

    ruta = _ruta_ticket(comanda)
    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_suffix(".tmp")
    temporal.write_text(ticket, encoding="utf-8")
    os.replace(temporal, ruta)

    comanda.impresa_en = utcnow()
    try:
        comanda.archivo_impresion = str(ruta.relative_to(settings.print_dir))
    except ValueError:
        comanda.archivo_impresion = str(ruta)
    logger.info("Comanda %s impresa en %s", comanda.id, ruta)
    return ruta


def ruta_archivo(comanda: Comanda) -> Path | None:
    if not comanda.archivo_impresion:
        return None
    ruta = Path(comanda.archivo_impresion)
    if not ruta.is_absolute():
        ruta = settings.print_dir / ruta
    return ruta


def _dinero(valor: int) -> str:
    return "$" + f"{valor:,}".replace(",", ".")


def _renglon(izquierda: str, derecha: str) -> str:
    espacio = max(ANCHO - len(izquierda) - len(derecha), 1)
    return izquierda + " " * espacio + derecha


def numero_factura(cuenta: Cuenta) -> str:
    return f"FAC-{cuenta.id:06d}"


def _hora_local(momento: datetime | None) -> str:
    if momento is None:
        return ""
    local = momento.replace(tzinfo=timezone.utc).astimezone(ZONA)
    return local.strftime("%Y-%m-%d %H:%M:%S")


def generar_factura(cuenta: Cuenta) -> str:
    pedidos = [pedido for pedido in cuenta.pedidos if pedido.cancelado_en is None]
    lineas = [linea for pedido in pedidos for linea in pedido.lineas if linea.activa]
    meseros = []
    for pedido in pedidos:
        if pedido.mesero.nombre not in meseros:
            meseros.append(pedido.mesero.nombre)
    total = cuenta.total_cobrado if cuenta.total_cobrado is not None else cuenta.total

    texto = [
        "=" * ANCHO,
        NOMBRE_RESTAURANTE.center(ANCHO),
        "FACTURA DE VENTA".center(ANCHO),
        "=" * ANCHO,
        _renglon(f"Factura: {numero_factura(cuenta)}", f"Mesa: {cuenta.mesa_numero}"),
        f"Cuenta: {cuenta.id}",
        f"Atendió: {', '.join(meseros)}",
        f"Fecha: {_hora_local(cuenta.cerrada_en or utcnow())}",
        "-" * ANCHO,
    ]
    for linea in lineas:
        texto.append(
            _renglon(f"{linea.cantidad} x {linea.nombre}", _dinero(linea.subtotal))
        )
        for opcion in linea.opciones:
            texto.append(f"   Opción: {opcion}")
        if linea.observacion:
            texto.append(f"   Obs: {linea.observacion}")
    texto.extend(["-" * ANCHO, _renglon("TOTAL", _dinero(total)), "-" * ANCHO])

    for pago in cuenta.pagos:
        etiqueta = {
            MetodoPago.EFECTIVO: "Efectivo",
            MetodoPago.TARJETA: "Tarjeta",
            MetodoPago.TRANSFERENCIA: "Transferencia",
        }.get(pago.metodo, pago.metodo.value.title())
        texto.append(_renglon(etiqueta, _dinero(pago.valor)))
        if pago.cambio:
            texto.append(_renglon("  Cambio", _dinero(pago.cambio)))
    texto.extend(["=" * ANCHO, "Gracias por su visita".center(ANCHO), ""])
    return "\n".join(texto)


def guardar_factura(cuenta: Cuenta, texto: str) -> str | None:
    if settings.print_mode in {"none", "off", "disabled"}:
        return None
    if settings.print_mode in {"console", "consola"}:
        print(texto)
        return None

    referencia = cuenta.cerrada_en or utcnow()
    dia = referencia.replace(tzinfo=timezone.utc).astimezone(ZONA).strftime("%Y-%m-%d")
    ruta = settings.print_dir / "facturas" / dia / f"factura-{cuenta.id:06d}.txt"
    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_suffix(".tmp")
    temporal.write_text(texto, encoding="utf-8")
    os.replace(temporal, ruta)
    logger.info("Factura de la cuenta %s guardada en %s", cuenta.id, ruta)
    try:
        return str(ruta.relative_to(settings.print_dir))
    except ValueError:
        return str(ruta)


def generar_ticket_ajuste(
    comanda: Comanda, linea: LineaPedido, anterior: int, nueva: int
) -> str:
    pedido = comanda.pedido
    momento = _hora_local(utcnow())
    return "\n".join(
        [
            "=" * ANCHO,
            NOMBRE_RESTAURANTE.center(ANCHO),
            "AJUSTE DE COMANDA".center(ANCHO),
            "=" * ANCHO,
            f"Comanda: {comanda.numero_area:03d}".ljust(28) + f"Área: {comanda.area.value}",
            f"Cuenta: {pedido.cuenta_id}".ljust(28) + f"Mesa: {pedido.mesa_numero}",
            f"Pedido: {pedido.id}",
            f"Fecha: {momento}",
            "-" * ANCHO,
            f"{linea.nombre}",
            f"Cantidad anterior: {anterior}",
            f"Cantidad nueva:    {nueva}",
            "=" * ANCHO,
            "",
        ]
    )


def imprimir_ajuste(
    comanda: Comanda, linea: LineaPedido, anterior: int, nueva: int
) -> Path | None:
    ticket = generar_ticket_ajuste(comanda, linea, anterior, nueva)
    modo = settings.print_mode

    if modo in {"none", "off", "disabled"}:
        return None
    if modo in {"console", "consola"}:
        print(ticket)
        return None

    ahora = datetime.now(timezone.utc)
    carpeta = settings.print_dir / comanda.area.value / ahora.strftime("%Y-%m-%d")
    ruta = carpeta / (
        f"ajuste-{comanda.numero_area:03d}-{comanda.id:06d}-"
        f"{ahora.strftime('%Y%m%d-%H%M%S-%f')}.txt"
    )
    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_suffix(".tmp")
    temporal.write_text(ticket, encoding="utf-8")
    os.replace(temporal, ruta)
    logger.info("Ajuste de la comanda %s impreso en %s", comanda.id, ruta)
    return ruta
