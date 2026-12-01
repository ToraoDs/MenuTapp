const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const money = n => '$ ' + Number(n || 0).toLocaleString('es-CO');
const MAX_CANTIDAD = 99;
const getToken = () => localStorage.getItem('pdv_token');
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fechaHora = iso => {
  if (!iso) return '';
  const conZona = /[zZ]$|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z';
  return new Date(conZona).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
};
function htmlLineas(lineas, cancelarEn = null) {
  if (!lineas || !lineas.length) return '';
  return `<div style="font-size:13px;display:grid;gap:3px;margin:6px 0">${lineas.map(l => {
    const anulada = l.activa === false;
    const opts = (l.opciones || []).length ? ` <small style="color:var(--mut)">(${esc(l.opciones.join(', '))})</small>` : '';
    const obs = l.observacion ? ` <small style="color:var(--mut)">· ${esc(l.observacion)}</small>` : '';
    const motivo = anulada && l.motivo_cancelacion ? ` <small style="color:var(--bad)">· ${esc(l.motivo_cancelacion)}</small>` : '';
    const quitar = cancelarEn && !anulada && l.id
      ? ` <button data-cancelar-linea="${l.id}" data-pedido="${cancelarEn}" aria-label="Cancelar plato" style="color:var(--bad);font-size:15px;padding:0 6px">✕</button>`
      : '';
    const cantidad = cancelarEn && !anulada && l.id
      ? ` <button data-qty-linea="${l.id}" data-pedido="${cancelarEn}" data-nueva="${l.cantidad - 1}" aria-label="Quitar una unidad" style="font-size:15px;padding:0 6px" ${l.cantidad <= 1 ? 'disabled' : ''}>−</button><button data-qty-linea="${l.id}" data-pedido="${cancelarEn}" data-nueva="${l.cantidad + 1}" aria-label="Agregar una unidad" style="font-size:15px;padding:0 6px" ${l.cantidad >= MAX_CANTIDAD ? 'disabled' : ''} title="Máximo ${MAX_CANTIDAD} unidades por producto">+</button>`
      : '';
    return `<div><span style="${anulada ? 'text-decoration:line-through;opacity:.6' : ''}">${l.cantidad}× ${esc(l.nombre)}${opts}${obs} — ${money(l.subtotal)}</span>${motivo}${cantidad}${quitar}</div>`;
  }).join('')}</div>`;
}

let MENU = [];
let ADMIN_MENU = [];
let ADMIN_GRUPOS = [];
let adminTab = 'cats';
let draft = null, filter = 'all', cat = 0, cur = null, curOpts = [], curQty = 1, openId = null;

function etiquetaCuenta(mesa, cuenta, pedido, comanda) {
  const partes = [`Mesa ${mesa}`];
  if (cuenta != null) partes.push(`Cuenta #${cuenta}`);
  if (pedido != null) partes.push(`Pedido #${pedido}`);
  if (comanda != null) partes.push(`Comanda #${comanda}`);
  return partes.join(' · ');
}

const AREAS_LABEL = {
  PARRILLA: 'Parrilla',
  SOPAS_ENTRADAS: 'Sopas y Entradas',
  BEBIDAS: 'Bebidas'
};

/* ---------- Mapa de imágenes reales (frontend/imagenes/) ---------- */
const PRODUCT_IMAGES = {
  // bebidas
  'agua botella': 'agua botella.jpg',
  'agua h2o': 'agua h20.jpg',
  'coca-cola 400 ml': 'coca.jpg',
  'gaseosa postobón 400 ml': 'postobon.jpg',
  'jugo hit 200 ml': 'hit 200.jpg',
  'jugo hit 500 ml': 'hit 500.jpg',
  'jarra de limonada': 'jarra limonada.jpg',
  'vaso de limonada': 'limonada.jpg',
  'pony malta 330 ml': 'ponymalta.jpg',
  'pony malta mini': 'ponymalta mini.jpg',
  'té limón/durazno': 'te.jpg',
  'águila': 'aguila.jpg',
  'club colombia': 'club colombia.jpg',
  'coronita': 'coronita.jpg',
  'heineken': 'heineken.jpg',
  'águila light': 'light.jpg',
  'poker': 'poker.jpg',
  'refajo andina': 'refajo.jpg',
  'cola y pola': 'cola.jpg',
  

  // helado
  'helado popsy': 'helado.jpg',

  // adiciones
  'aguacate': 'aguacate.jpg',
  'arepa': 'arepa.jpg',
  'arroz': 'arroz.jpg',
  'papa criolla': 'criolla.jpg',
  'guacamole': 'guacamole.jpg',
  'papa salada': 'papa salada.jpg',
  'papas a la francesa': 'papa.jpg',
  'plátano': 'platano.jpg',

  // demas marikadas 
  'ajiaco normal (22 onz)': 'ajiaco.jpeg',
  'ajiaco pequeño (15 onz)': 'ajiacoPequeño.jpeg',
  'chicharrones': 'chicharrones.jpeg',
  'chorizo': 'chorizo.jpeg',
  'churrasco': 'churrasco.jpeg',
  'frijolada': 'frijolada.jpeg',
  'insaciable': 'insaciable.jpeg',
  'longaniza': 'longaniza.jpeg',
  'mazamorra normal (22 onz)': 'mazamorra.jpeg',
  'mazamorra pequeña (15 onz)': 'mazamorraPequeña.jpeg',
  'medio plato mixta 3 carnes': 'Medio plato mixta 3 carnes.jpeg',
  //'mixta 2 carnes': 'Mixta 1-2.jpeg',
  //'mixta 3 carnes': 'Mixta 1-2.jpeg',
  'mondongo normal (22 onz)': 'mondongo.jpeg',
  'mondongo pequeño (15 onz)': 'mondongoPequeño.jpeg',
  'parrillada': 'parrillada.jpeg',
  'patacones': 'patacones.jpeg',
  'pechuga': 'pechuga de pollo.jpeg',
  'pechuga de pollo': 'pechuga de pollo.jpeg',
  'punta de anca': 'punta de anca.jpeg',
  'rellena': 'rellena.jpeg',
  'solo costilla': 'solo costilla.jpeg'
};

function obtenerImagenProducto(nombre) {
  const clave = (nombre || '').trim().toLowerCase();
  const archivo = PRODUCT_IMAGES[clave];
  return archivo ? encodeURI(`/imagenes/${archivo}`) : null;
}

function renderPhProducto(p, m, contenidoHtml = '') {
  const imgUrl = obtenerImagenProducto(p.nombre);
  if (imgUrl) {
    return `<div class="ph has-img" style="background-image:linear-gradient(to top,rgba(0,0,0,.78) 0%,rgba(0,0,0,.15) 55%,rgba(0,0,0,.1) 100%),url('${imgUrl}')">${contenidoHtml}</div>`;
  }
  return `<div class="ph" style="background:linear-gradient(135deg,hsl(${m.hue} 55% 38%),hsl(${m.hue + 30} 60% 22%))">${contenidoHtml}</div>`;
}

/* ---------- Cliente API con token JWT ---------- */
const ROLES_LABEL = {
  ADMINISTRADOR: 'Administrador',
  MESERO: 'Mesero',
  CAJERA: 'Cajera',
  ENCARGADO_AREA: 'Encargado de área',
  PATINADOR: 'Patinador'
};

const ROL_PERMISOS = {
  ADMINISTRADOR: {
    inicio: 'orders',
    nav: ['orders', 'sales', 'menu', 'users', 'reports'],
    vistas: ['orders', 'sales', 'menu', 'detail', 'admin-menu', 'users', 'kds', 'reports']
  },
  MESERO: {
    inicio: 'orders',
    nav: ['orders', 'menu'],
    vistas: ['orders', 'menu', 'detail']
  },
  CAJERA: {
    inicio: 'sales',
    nav: ['sales', 'reports'],
    vistas: ['sales', 'reports']
  },
  ENCARGADO_AREA: {
    inicio: 'kds',
    nav: ['kds'],
    vistas: ['kds']
  },
  PATINADOR: {
    inicio: 'kds',
    nav: ['kds'],
    vistas: ['kds']
  }
};

function getUsuarioActual() {
  try {
    return JSON.parse(localStorage.getItem('pdv_usuario') || 'null');
  } catch {
    return null;
  }
}

function aplicarPermisosRol() {
  const u = getUsuarioActual();
  const rol = u?.rol;
  const conf = ROL_PERMISOS[rol] || { inicio: 'orders', nav: [], vistas: [] };

  const btnKds = $('#btnOpenKds');
  if (btnKds) {
    btnKds.style.display = ['ADMINISTRADOR', 'ENCARGADO_AREA', 'PATINADOR'].includes(rol) ? '' : 'none';
  }

  const btnAdmin = $('#openAdminMenu');
  if (btnAdmin) {
    btnAdmin.style.display = rol === 'ADMINISTRADOR' ? '' : 'none';
  }

  $$('nav button[data-go]').forEach(b => {
    b.style.display = conf.nav.includes(b.dataset.go) ? '' : 'none';
  });
}

function mostrarLogin(mensaje = '') {
  detenerRefresco();
  localStorage.removeItem('pdv_token');
  localStorage.removeItem('pdv_usuario');
  $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-login'));
  const nav = $('nav');
  if (nav) nav.style.display = 'none';
  const err = $('#loginErr');
  if (err) {
    err.textContent = mensaje;
    err.style.display = mensaje ? 'block' : 'none';
  }
}

async function asegurarToken() {
  const token = localStorage.getItem('pdv_token');
  if (!token) {
    mostrarLogin();
    throw new Error('No hay sesión activa');
  }
  return token;
}

function mensajeError(detalle) {
  if (Array.isArray(detalle)) return detalle.map(d => d.msg || String(d)).join('; ') || 'Error en la petición';
  return detalle || 'Error en la petición';
}

async function api(url, options = {}) {
  const token = await asegurarToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers || {})
    }
  });

  if (res.status === 401) {
    mostrarLogin('Tu sesión expiró. Inicia sesión de nuevo.');
    throw new Error('Sesión expirada o no autorizada');
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    const e = new Error(mensajeError(err.detail));
    e.status = res.status;
    throw e;
  }
  return res.status === 204 ? null : res.json();
}

const REFRESCO_MS = 3000;
const REFRESCO_EVENTO_MS = 150;
const SSE_ESPERA_MIN_MS = 3000;
const SSE_ESPERA_MAX_MS = 15000;
const EVENTOS_SSE = ['pedido_creado', 'pedido_confirmado', 'pedido_cancelado', 'linea_cancelada', 'comanda_creada', 'comanda_estado', 'comanda_entregada', 'linea_actualizada', 'cuenta_enviada_caja', 'pago_parcial', 'cuenta_pagada', 'cuenta_cancelada', 'mesa_actualizada'];

const solicitudes = {};
const completadas = {};
let firmas = {};
let sseSource = null;
let sseTemporizador = null;
let sseGeneracion = 0;
let sseIntentos = 0;
let sseConectando = false;
let pollingId = null;
let eventoPendiente = null;

const vistaActiva = () => (document.querySelector('.view.on')?.id || '').replace(/^v-/, '');

async function pedirRecurso(clave, url, opts = {}) {
  const enVuelo = solicitudes[clave];
  if (enVuelo && opts.omitirSiOcupado) return undefined;
  if (opts.maxEdadMs) {
    const previa = completadas[clave];
    const reciente = previa && previa.url === url && Date.now() - previa.en < opts.maxEdadMs;
    if (enVuelo || reciente) return undefined;
  }
  if (enVuelo) enVuelo.abort();
  const controlador = new AbortController();
  solicitudes[clave] = controlador;
  try {
    const datos = await api(url, { signal: controlador.signal });
    if (solicitudes[clave] !== controlador) return undefined;
    completadas[clave] = { url, en: Date.now() };
    return datos;
  } catch (e) {
    if (e.name === 'AbortError' || solicitudes[clave] !== controlador) return undefined;
    throw e;
  } finally {
    if (solicitudes[clave] === controlador) delete solicitudes[clave];
  }
}

function hayCambios(clave, url, datos, opts = {}) {
  const firma = `${url}|${JSON.stringify(datos)}`;
  if (!opts.forzar && firmas[clave] === firma) return false;
  firmas[clave] = firma;
  return true;
}

function refrescarVista(vista = vistaActiva(), opts = {}) {
  const base = { silencioso: true, ...opts };
  switch (vista) {
    case 'orders':
    case 'detail':
      return Promise.all([cargarPedidosAPI(base), cargarMesas(base)]);
    case 'menu':
      return cargarMesas(base);
    case 'kds':
      return cargarComandas(base);
    case 'sales':
      return cargarCuentas(base);
    default:
      return Promise.resolve();
  }
}

function refrescarPorEvento() {
  if (eventoPendiente) return;
  eventoPendiente = setTimeout(() => {
    eventoPendiente = null;
    if (getToken()) refrescarVista();
  }, REFRESCO_EVENTO_MS);
}

function estadoSSE(enVivo) {
  const st = $('#sseStatus');
  if (!st) return;
  st.textContent = enVivo ? 'SSE: en vivo' : 'SSE: reconectando...';
  st.className = enVivo ? 'tag g' : 'tag w';
}

function cerrarSSE() {
  sseGeneracion += 1;
  clearTimeout(sseTemporizador);
  sseTemporizador = null;
  if (sseSource) {
    sseSource.close();
    sseSource = null;
  }
}

function programarReconexionSSE() {
  if (sseTemporizador || !getToken()) return;
  const espera = Math.min(SSE_ESPERA_MIN_MS * 2 ** sseIntentos, SSE_ESPERA_MAX_MS);
  sseIntentos += 1;
  sseTemporizador = setTimeout(() => {
    sseTemporizador = null;
    conectarSSE();
  }, espera);
}

async function conectarSSE() {
  cerrarSSE();
  if (!getToken()) return;
  const generacion = sseGeneracion;
  sseConectando = true;
  try {
    const res = await api('/api/auth/eventos-token', { method: 'POST' });
    if (generacion !== sseGeneracion) return;
    const es = new EventSource(`/api/eventos?token=${encodeURIComponent(res.token)}`);
    sseSource = es;
    es.onopen = () => {
      if (generacion !== sseGeneracion) return;
      sseIntentos = 0;
      estadoSSE(true);
      refrescarVista(undefined, { maxEdadMs: 1500 });
    };
    es.onerror = () => {
      if (generacion !== sseGeneracion) return;
      estadoSSE(false);
      cerrarSSE();
      programarReconexionSSE();
    };
    EVENTOS_SSE.forEach(ev => es.addEventListener(ev, refrescarPorEvento));
  } catch (e) {
    if (generacion !== sseGeneracion) return;
    console.warn('SSE no iniciado:', e.message);
    estadoSSE(false);
    programarReconexionSSE();
  } finally {
    if (generacion === sseGeneracion) sseConectando = false;
  }
}

function iniciarRefresco() {
  clearInterval(pollingId);
  pollingId = setInterval(() => {
    if (document.hidden || !getToken()) return;
    refrescarVista(undefined, { omitirSiOcupado: true });
  }, REFRESCO_MS);
}

function detenerRefresco() {
  cerrarSSE();
  sseIntentos = 0;
  sseConectando = false;
  clearInterval(pollingId);
  pollingId = null;
  clearTimeout(eventoPendiente);
  eventoPendiente = null;
  Object.keys(solicitudes).forEach(k => {
    solicitudes[k].abort();
    delete solicitudes[k];
  });
  Object.keys(completadas).forEach(k => delete completadas[k]);
  firmas = {};
}

function alVolver() {
  if (document.hidden || !getToken()) return;
  if (!sseSource && !sseConectando) {
    sseIntentos = 0;
    conectarSSE();
  }
  refrescarVista(undefined, { maxEdadMs: 1000 });
}

document.addEventListener('visibilitychange', alVolver);
window.addEventListener('focus', alVolver);
window.addEventListener('online', alVolver);

async function cargarMenu() {
  try {
    MENU = await api('/api/menu');
    if (cat >= MENU.length) cat = 0;
    renderMenu();
  } catch (e) {
    console.error('Error cargando menú:', e);
    $('#ctitle').textContent = 'Error al cargar el menú';
    $('#grid').innerHTML = `<p style="color:var(--bad)">${e.message}</p>`;
  }
}

/* ---------- Navegación ---------- */
function go(v) {
  const u = getUsuarioActual();
  if (v !== 'login' && u) {
    const conf = ROL_PERMISOS[u.rol];
    if (conf && !conf.vistas.includes(v)) {
      v = conf.inicio;
    }
  }
  const anterior = vistaActiva();
  $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v));
  const navKey = v === 'detail' ? 'orders' : (v === 'admin-menu' ? 'menu' : v);
  $$('nav button[data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === navKey));
  if (v !== anterior && v !== 'login' && getToken()) refrescarVista(v, { maxEdadMs: 1500 });
}

const total = o => o.lines.reduce((s, l) => s + l.unit * l.qty, 0);
const count = o => o.lines.reduce((s, l) => s + l.qty, 0);
const mins = o => Math.max(0, Math.floor((Date.now() - o.t) / 60000));
const hhmm = d => d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false });

/* ---------- Pedidos ---------- */
$('#chips').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderPedidosAPI(); } };
$('#newOrder').onclick = () => { draft = { t: Date.now(), lines: [], paid: false }; cat = 0; $('#q').value = ''; renderMenu(); go('menu'); };

/* ---------- Menú (conectado a /api/menu) ---------- */
function renderMenu() {
  aplicarPermisosRol();
  if (!MENU.length) {
    $('#cats').innerHTML = '';
    $('#ctitle').textContent = 'Cargando menú...';
    $('#grid').innerHTML = '';
    return;
  }

  $('#cats').innerHTML = MENU.map((m, i) => `<button class="${i === cat ? 'on' : ''}" data-i="${i}">${m.nombre} ${m.emoji || ''}</button>`).join('');
  const q = $('#q').value.trim().toLowerCase();
  let items, title;

  if (q) {
    items = MENU.flatMap(m => m.productos.map(p => ({ p, m }))).filter(x => x.p.nombre.toLowerCase().includes(q));
    title = 'Resultados de la búsqueda';
  } else {
    const actual = MENU[cat];
    items = actual.productos.map(p => ({ p, m: actual }));
    title = actual.nombre;
  }

  $('#ctitle').textContent = title;
  $('#grid').innerHTML = items.length ? items.map(x => `<button class="prod" data-id="${x.p.id}">
    ${renderPhProducto(x.p, x.m, `<span>${obtenerImagenProducto(x.p.nombre) ? '' : (x.m.emoji || '')}</span>${x.p.nombre}`)}
    <p>${money(x.p.precio)}</p></button>`).join('')
    : '<p style="color:var(--mut)">Sin resultados. Prueba con otra palabra.</p>';

  const n = draft ? count(draft) : 0;
  $('#cartSum').textContent = n ? `${n} producto(s) · ${money(total(draft))}` : 'Aún no hay productos';
}

$('#cats').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { cat = +b.dataset.i; $('#q').value = ''; renderMenu(); } };
$('#q').oninput = renderMenu;
$('#grid').onclick = e => {
  const b = e.target.closest('[data-id]');
  if (!b) return;
  const prodId = +b.dataset.id;
  const p = MENU.flatMap(m => m.productos).find(p => p.id === prodId);
  if (p) openProduct(p);
};
$('#free').onclick = () => {
  const n = prompt('Nombre del producto libre');
  if (!n) return;
  const v = parseInt(prompt('Precio (COP)'), 10);
  if (v > 0) {
    if (!draft) draft = { t: Date.now(), lines: [], paid: false };
    draft.lines.push({ producto_id: null, name: n.toUpperCase(), qty: 1, unit: v, opts: [], opcion_ids: [] });
    renderMenu();
  }
};
$('#toOrder').onclick = () => {
  if (!draft || !draft.lines.length) { alert('Agrega al menos un producto.'); return; }
  REVISION = { modo: 'draft', pedidoId: null };
  renderRevision();
  go('detail');
};

/* ---------- Producto (personalización desde JSON de API) ---------- */
function openProduct(p) {
  cur = p;
  curOpts = (p.grupos || []).map(() => []);
  curQty = 1;
  $('#mTitle').textContent = p.nombre.toUpperCase();
  const m = MENU.find(m => m.productos.some(prod => prod.id === p.id)) || { hue: 20, emoji: '' };
  const tieneImg = Boolean(obtenerImagenProducto(p.nombre));

  $('#mBody').innerHTML = `<div class="pinfo"><div><p>${p.descripcion || ''}</p><b style="font-size:20px">${money(p.precio)}</b></div>
    ${renderPhProducto(p, m, tieneImg ? '' : `<span style="position:static;font-size:44px;margin:auto">${m.emoji || ''}</span>`)}</div>` +
    (p.grupos || []).map((g, gi) => `<div class="grp"><h4>${g.titulo}</h4><small>Selecciona hasta ${g.max_opciones} opción(es)</small>
      <div class="opts">${g.opciones.map((o, oi) => `<button class="opt" data-g="${gi}" data-o="${oi}"><span class="bx"></span><span>${o.nombre}<em>${o.precio ? '+ ' + money(o.precio) : 'Gratis'}</em></span></button>`).join('')}</div>
    </div>`).join('');

  syncModal();
  $('#modal').classList.add('on');
}

function unit() {
  const grupos = cur.grupos || [];
  return cur.precio + grupos.reduce((s, g, gi) => s + curOpts[gi].reduce((a, oi) => a + g.opciones[oi].precio, 0), 0);
}

function syncModal() {
  const grupos = cur.grupos || [];
  $$('#mBody .opt').forEach(b => {
    const gi = +b.dataset.g, oi = +b.dataset.o, sel = curOpts[gi].includes(oi);
    b.classList.toggle('on', sel);
    b.classList.toggle('off', !sel && curOpts[gi].length >= grupos[gi].max_opciones && grupos[gi].max_opciones > 1);
  });
  $('#mQty').textContent = curQty;
  $('#mMinus').disabled = curQty <= 1;
  $('#mPlus').disabled = curQty >= MAX_CANTIDAD;
  $('#mPlus').title = curQty >= MAX_CANTIDAD ? `Máximo ${MAX_CANTIDAD} unidades por producto` : '';
  $('#mAdd').textContent = 'Agregar ' + money(unit() * curQty);
}

$('#mBody').onclick = e => {
  const b = e.target.closest('.opt');
  if (!b) return;
  const gi = +b.dataset.g, oi = +b.dataset.o, a = curOpts[gi], max = cur.grupos[gi].max_opciones;
  if (a.includes(oi)) a.splice(a.indexOf(oi), 1);
  else if (max === 1) curOpts[gi] = [oi];
  else if (a.length < max) a.push(oi);
  syncModal();
};
$('#mMinus').onclick = () => { if (curQty > 1) { curQty--; syncModal(); } };
$('#mPlus').onclick = () => { if (curQty < MAX_CANTIDAD) { curQty++; syncModal(); } };
$('#mClose').onclick = () => $('#modal').classList.remove('on');
$('#modal').onclick = e => { if (e.target.id === 'modal') $('#modal').classList.remove('on'); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    $('#modal').classList.remove('on');
    $('#adminModal').classList.remove('on');
  }
});

$('#mAdd').onclick = () => {
  if (!draft) draft = { t: Date.now(), lines: [], paid: false };
  const grupos = cur.grupos || [];
  const elegidas = grupos.flatMap((g, gi) => curOpts[gi].map(oi => g.opciones[oi]));
  draft.lines.push({
    producto_id: cur.id,
    name: cur.nombre.toUpperCase(),
    qty: curQty,
    unit: unit(),
    opts: elegidas.map(o => o.nombre),
    opcion_ids: elegidas.map(o => o.id)
  });
  $('#modal').classList.remove('on');
  renderMenu();
};

/* ---------- GESTIÓN DE MENÚ (Administración) ---------- */
async function cargarAdminMenu() {
  try {
    const incluir = $('#chkInactivos').checked;
    const [menuData, gruposData] = await Promise.all([
      api(`/api/menu?incluir_inactivos=${incluir}`),
      api(`/api/menu/grupos?incluir_inactivos=${incluir}`)
    ]);
    ADMIN_MENU = menuData;
    ADMIN_GRUPOS = gruposData;
    actualizarFiltroCategoriasAdmin();
    renderAdminView();
  } catch (e) {
    $('#adminContent').innerHTML = `<div class="empty" style="color:var(--bad)">Error: ${e.message}</div>`;
  }
}

function actualizarFiltroCategoriasAdmin() {
  const sel = $('#adminCatFilter');
  const valorPrevio = sel.value;
  sel.innerHTML = '<option value="all">Todas las categorías</option>' +
    ADMIN_MENU.map(c => `<option value="${c.id}">${c.nombre}${c.activo ? '' : ' (Inactiva)'}</option>`).join('');
  if ([...sel.options].some(o => o.value === valorPrevio)) {
    sel.value = valorPrevio;
  }
}

function renderAdminView() {
  const btnNew = $('#btnAdminNew');
  const prodFilters = $('#adminProdFilters');

  if (adminTab === 'cats') {
    btnNew.style.display = '';
    btnNew.textContent = '+ Nueva Categoría';
    prodFilters.style.display = 'none';
    renderAdminCategorias();
  } else if (adminTab === 'prods') {
    btnNew.style.display = '';
    btnNew.textContent = '+ Nuevo Producto';
    prodFilters.style.display = 'flex';
    renderAdminProductos();
  } else {
    btnNew.style.display = '';
    btnNew.textContent = '+ Nuevo Grupo';
    prodFilters.style.display = 'none';
    renderAdminGrupos();
  }
}

/* --- 1. CATEGORÍAS --- */
function renderAdminCategorias() {
  if (!ADMIN_MENU.length) {
    $('#adminContent').innerHTML = '<div class="empty">No hay categorías registradas.</div>';
    return;
  }

  $('#adminContent').innerHTML = ADMIN_MENU.map(c => {
    const activosCount = (c.productos || []).filter(p => p.activo).length;
    const totalProds = (c.productos || []).length;
    return `
      <div class="admin-card ${c.activo ? '' : 'inactive'}">
        <div class="row">
          <div>
            <span class="swatch" style="background:hsl(${c.hue} 60% 42%)"></span>
            <b>${c.emoji ? c.emoji + ' ' : ''}${c.nombre}</b>
          </div>
          <span class="tag ${c.activo ? 'g' : 'w'}">${c.activo ? 'Activa' : 'Inactiva'}</span>
        </div>
        <div class="row" style="font-size:13px;color:var(--mut)">
          <span>Área: <b>${AREAS_LABEL[c.area] || c.area}</b></span>
          <span>Posición: ${c.posicion} · Productos: ${activosCount}/${totalProds}</span>
        </div>
        <div class="admin-actions">
          <button class="btn ghost sm" data-edit-cat="${c.id}">Editar</button>
          ${c.activo
            ? `<button class="btn bad sm" data-del-cat="${c.id}">Desactivar</button>`
            : `<button class="btn ok sm" data-act-cat="${c.id}">Reactivar</button>`
          }
        </div>
      </div>
    `;
  }).join('');
}

function abrirModalCategoria(catObj = null) {
  const esEdicion = Boolean(catObj);
  $('#amTitle').textContent = esEdicion ? `Editar categoría: ${catObj.nombre}` : 'Nueva categoría';

  $('#amForm').innerHTML = `
    <div class="field">
      <label for="catNombre">Nombre *</label>
      <input id="catNombre" required maxlength="80" value="${esEdicion ? catObj.nombre : ''}" placeholder="Ej. Postres">
    </div>
    <div class="field">
      <label for="catArea">Área de preparación *</label>
      <select id="catArea" required>
        <option value="PARRILLA" ${catObj?.area === 'PARRILLA' ? 'selected' : ''}>Parrilla</option>
        <option value="SOPAS_ENTRADAS" ${catObj?.area === 'SOPAS_ENTRADAS' ? 'selected' : ''}>Sopas y Entradas</option>
        <option value="BEBIDAS" ${catObj?.area === 'BEBIDAS' ? 'selected' : ''}>Bebidas</option>
      </select>
    </div>
    <div class="row">
      <div class="field" style="flex:1">
        <label for="catEmoji">Emoji (opcional)</label>
        <input id="catEmoji" maxlength="8" value="${esEdicion ? (catObj.emoji || '') : ''}" placeholder="Ej. 🥩">
      </div>
      <div class="field" style="flex:1">
        <label for="catPosicion">Posición (orden)</label>
        <input id="catPosicion" type="number" min="0" value="${esEdicion ? catObj.posicion : ADMIN_MENU.length}">
      </div>
    </div>
    <div class="field">
      <label for="catHue">Color de tarjeta (Tono HSL: <span id="hueVal">${esEdicion ? catObj.hue : 25}</span>°)</label>
      <input id="catHue" type="range" min="0" max="360" value="${esEdicion ? catObj.hue : 25}">
      <div id="huePreview" style="height:28px;border-radius:6px;background:linear-gradient(135deg,hsl(${esEdicion ? catObj.hue : 25} 55% 38%),hsl(${(esEdicion ? catObj.hue : 25) + 30} 60% 22%))"></div>
    </div>
    <div class="row" style="margin-top:6px">
      <button type="button" class="btn ghost" id="amCancel" style="flex:1">Cancelar</button>
      <button type="submit" class="btn ok" style="flex:1">${esEdicion ? 'Guardar cambios' : 'Crear categoría'}</button>
    </div>
  `;

  $('#catHue').oninput = e => {
    const h = +e.target.value;
    $('#hueVal').textContent = h;
    $('#huePreview').style.background = `linear-gradient(135deg,hsl(${h} 55% 38%),hsl(${h + 30} 60% 22%))`;
  };
  $('#amCancel').onclick = () => $('#adminModal').classList.remove('on');

  $('#amForm').onsubmit = async e => {
    e.preventDefault();
    const payload = {
      nombre: $('#catNombre').value.trim(),
      area: $('#catArea').value,
      emoji: $('#catEmoji').value.trim(),
      hue: parseInt($('#catHue').value, 10) || 0,
      posicion: parseInt($('#catPosicion').value, 10) || 0
    };

    try {
      if (esEdicion) {
        await api(`/api/menu/categorias/${catObj.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/menu/categorias', { method: 'POST', body: JSON.stringify(payload) });
      }
      $('#adminModal').classList.remove('on');
      await Promise.all([cargarAdminMenu(), cargarMenu()]);
    } catch (err) {
      alert(err.message);
    }
  };

  $('#adminModal').classList.add('on');
}

async function desactivarCategoria(id) {
  try {
    await api(`/api/menu/categorias/${id}`, { method: 'DELETE' });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    if (err.status === 409) {
      const confirmarCascada = confirm(
        'Esta categoría tiene productos activos.\n¿Deseas desactivar la categoría junto con todos sus productos?'
      );
      if (!confirmarCascada) return;
      try {
        await api(`/api/menu/categorias/${id}?cascade=true`, { method: 'DELETE' });
        await Promise.all([cargarAdminMenu(), cargarMenu()]);
      } catch (err2) {
        alert(err2.message);
      }
    } else {
      alert(err.message);
    }
  }
}

async function reactivarCategoria(id) {
  try {
    await api(`/api/menu/categorias/${id}`, { method: 'PUT', body: JSON.stringify({ activo: true }) });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    alert(err.message);
  }
}

/* --- 2. PRODUCTOS --- */
function renderAdminProductos() {
  const catFilter = $('#adminCatFilter').value;
  const search = $('#adminProdSearch').value.trim().toLowerCase();

  let productos = ADMIN_MENU.flatMap(c =>
    (c.productos || []).map(p => ({ ...p, categoriaNombre: c.nombre, categoriaActiva: c.activo, categoriaHue: c.hue }))
  );

  if (catFilter !== 'all') {
    productos = productos.filter(p => p.categoria_id === +catFilter);
  }
  if (search) {
    productos = productos.filter(p =>
      p.nombre.toLowerCase().includes(search) || (p.descripcion || '').toLowerCase().includes(search)
    );
  }

  if (!productos.length) {
    $('#adminContent').innerHTML = '<div class="empty">No se encontraron productos con ese filtro.</div>';
    return;
  }

  $('#adminContent').innerHTML = productos.map(p => {
    const gruposTags = (p.grupos || []).map(g => `<span class="tag">${g.titulo}</span>`).join(' ');
    return `
      <div class="admin-card ${p.activo && p.categoriaActiva ? '' : 'inactive'}">
        <div class="row">
          <b>${p.nombre}</b>
          <span style="font-weight:700;color:var(--pri)">${money(p.precio)}</span>
        </div>
        <div class="row" style="font-size:13px;color:var(--mut)">
          <span>
            <span class="swatch" style="background:hsl(${p.categoriaHue} 60% 42%)"></span>
            ${p.categoriaNombre}${p.categoriaActiva ? '' : ' (Cat. inactiva)'}
          </span>
          <span class="tag ${p.activo ? 'g' : 'w'}">${p.activo ? 'Activo' : 'Inactivo'}</span>
        </div>
        ${p.descripcion ? `<small style="color:var(--mut)">${p.descripcion}</small>` : ''}
        ${gruposTags ? `<div style="display:flex;gap:4px;flex-wrap:wrap">${gruposTags}</div>` : ''}
        <div class="admin-actions">
          <button class="btn ghost sm" data-edit-prod="${p.id}">Editar</button>
          ${p.activo
            ? `<button class="btn bad sm" data-del-prod="${p.id}">Desactivar</button>`
            : `<button class="btn ok sm" data-act-prod="${p.id}">Reactivar</button>`
          }
        </div>
      </div>
    `;
  }).join('');
}

function abrirModalProducto(prodObj = null) {
  const esEdicion = Boolean(prodObj);
  const categoriasActivas = ADMIN_MENU.filter(c => c.activo);

  if (!categoriasActivas.length) {
    alert('Debes tener al menos una categoría activa para crear o editar productos.');
    return;
  }

  const catSeleccionadaId = esEdicion
    ? prodObj.categoria_id
    : ($('#adminCatFilter').value !== 'all' ? +$('#adminCatFilter').value : categoriasActivas[0].id);

  const gruposAsignadosIds = new Set((prodObj?.grupos || []).map(g => g.id));
  const gruposActivos = ADMIN_GRUPOS.filter(g => g.activo);

  $('#amTitle').textContent = esEdicion ? `Editar producto: ${prodObj.nombre}` : 'Nuevo producto';

  $('#amForm').innerHTML = `
    <div class="field">
      <label for="prodCat">Categoría *</label>
      <select id="prodCat" required>
        ${categoriasActivas.map(c => `<option value="${c.id}" ${c.id === catSeleccionadaId ? 'selected' : ''}>${c.nombre} (${AREAS_LABEL[c.area] || c.area})</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="prodNombre">Nombre del producto *</label>
      <input id="prodNombre" required maxlength="120" value="${esEdicion ? prodObj.nombre : ''}" placeholder="Ej. Lomo fino 300gr">
    </div>
    <div class="row">
      <div class="field" style="flex:1">
        <label for="prodPrecio">Precio (COP) *</label>
        <input id="prodPrecio" type="number" required min="0" step="100" value="${esEdicion ? prodObj.precio : ''}" placeholder="Ej. 45000">
      </div>
      <div class="field" style="flex:1">
        <label for="prodPosicion">Posición (orden)</label>
        <input id="prodPosicion" type="number" min="0" value="${esEdicion ? prodObj.posicion : 0}">
      </div>
    </div>
    <div class="field">
      <label for="prodDesc">Descripción</label>
      <textarea id="prodDesc" rows="2" maxlength="500" placeholder="Ingredientes o acompañamientos...">${esEdicion ? (prodObj.descripcion || '') : ''}</textarea>
    </div>
    <div class="field">
      <label>Grupos de opciones / modificadores</label>
      <div style="display:grid;gap:6px;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--bg)">
        ${gruposActivos.length
          ? gruposActivos.map(g => `
            <label style="display:flex;align-items:center;gap:8px;color:var(--tx);font-weight:400;cursor:pointer">
              <input type="checkbox" name="prodGrupo" value="${g.id}" ${gruposAsignadosIds.has(g.id) ? 'checked' : ''}>
              <span><b>${g.titulo}</b> <small style="color:var(--mut)">(máx. ${g.max_opciones} · ${g.opciones.length} opciones)</small></span>
            </label>
          `).join('')
          : '<small style="color:var(--mut)">No hay grupos de opciones activos.</small>'
        }
      </div>
    </div>
    <div class="row" style="margin-top:6px">
      <button type="button" class="btn ghost" id="amCancel" style="flex:1">Cancelar</button>
      <button type="submit" class="btn ok" style="flex:1">${esEdicion ? 'Guardar cambios' : 'Crear producto'}</button>
    </div>
  `;

  $('#amCancel').onclick = () => $('#adminModal').classList.remove('on');

  $('#amForm').onsubmit = async e => {
    e.preventDefault();
    const categoriaId = parseInt($('#prodCat').value, 10);
    const grupoIds = [...$('#amForm').querySelectorAll('input[name="prodGrupo"]:checked')].map(cb => +cb.value);

    const payload = {
      categoria_id: categoriaId,
      nombre: $('#prodNombre').value.trim(),
      precio: parseInt($('#prodPrecio').value, 10) || 0,
      descripcion: $('#prodDesc').value.trim(),
      posicion: parseInt($('#prodPosicion').value, 10) || 0,
      grupo_ids: grupoIds
    };

    try {
      if (esEdicion) {
        await api(`/api/menu/productos/${prodObj.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api(`/api/menu/categorias/${categoriaId}/productos`, { method: 'POST', body: JSON.stringify(payload) });
      }
      $('#adminModal').classList.remove('on');
      await Promise.all([cargarAdminMenu(), cargarMenu()]);
    } catch (err) {
      alert(err.message);
    }
  };

  $('#adminModal').classList.add('on');
}

async function desactivarProducto(id) {
  if (!confirm('¿Desactivar este producto del menú?')) return;
  try {
    await api(`/api/menu/productos/${id}`, { method: 'DELETE' });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    alert(err.message);
  }
}

async function reactivarProducto(id) {
  try {
    await api(`/api/menu/productos/${id}`, { method: 'PUT', body: JSON.stringify({ activo: true }) });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    alert(err.message);
  }
}

/* --- 3. GRUPOS DE OPCIONES Y OPCIONES --- */
function renderAdminGrupos() {
  if (!ADMIN_GRUPOS.length) {
    $('#adminContent').innerHTML = '<div class="empty">No hay grupos de opciones registrados.</div>';
    return;
  }

  $('#adminContent').innerHTML = ADMIN_GRUPOS.map(g => {
    const opcionesHtml = (g.opciones || []).map(o => `
      <div class="row" style="padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);opacity:${o.activo ? '1' : '.55'}">
        <span style="font-size:13px">
          ${o.nombre} <small style="color:var(--mut)">(${o.precio ? '+ ' + money(o.precio) : 'Gratis'})</small>
          ${o.activo ? '' : '<span class="tag w" style="margin-left:4px">Inactiva</span>'}
        </span>
        <span style="display:flex;gap:4px">
          <button class="btn ghost sm" data-edit-opt="${o.id}" data-grupo-id="${g.id}" style="padding:3px 7px;font-size:12px">✎</button>
          ${o.activo
            ? `<button class="btn bad sm" data-del-opt="${o.id}" style="padding:3px 7px;font-size:12px">✕</button>`
            : `<button class="btn ok sm" data-act-opt="${o.id}" style="padding:3px 7px;font-size:12px">↺</button>`
          }
        </span>
      </div>
    `).join('');

    return `
      <div class="admin-card ${g.activo ? '' : 'inactive'}">
        <div class="row">
          <b>${g.titulo}</b>
          <span class="tag ${g.activo ? 'g' : 'w'}">${g.activo ? 'Activo' : 'Inactivo'}</span>
        </div>
        <small style="color:var(--mut)">Máximo seleccionable: <b>${g.max_opciones}</b> opción(es)</small>
        <div style="display:grid;gap:6px;margin-top:4px">
          ${opcionesHtml || '<small style="color:var(--mut)">Sin opciones todavía.</small>'}
        </div>
        <div class="admin-actions">
          ${g.activo ? `<button class="btn sm" data-add-opt="${g.id}">+ Opción</button>` : ''}
          <button class="btn ghost sm" data-edit-grp="${g.id}">Editar grupo</button>
          ${g.activo
            ? `<button class="btn bad sm" data-del-grp="${g.id}">Desactivar</button>`
            : `<button class="btn ok sm" data-act-grp="${g.id}">Reactivar</button>`
          }
        </div>
      </div>
    `;
  }).join('');
}

function abrirModalGrupo(grpObj = null) {
  const esEdicion = Boolean(grpObj);
  $('#amTitle').textContent = esEdicion ? `Editar grupo: ${grpObj.titulo}` : 'Nuevo grupo de opciones';

  $('#amForm').innerHTML = `
    <div class="field">
      <label for="grpTitulo">Título del grupo *</label>
      <input id="grpTitulo" required maxlength="80" value="${esEdicion ? grpObj.titulo : ''}" placeholder="Ej. Término de carne">
    </div>
    <div class="field">
      <label for="grpMax">Máximo de opciones permitidas (1 a 20) *</label>
      <input id="grpMax" type="number" required min="1" max="20" value="${esEdicion ? grpObj.max_opciones : 1}">
    </div>
    <div class="row" style="margin-top:6px">
      <button type="button" class="btn ghost" id="amCancel" style="flex:1">Cancelar</button>
      <button type="submit" class="btn ok" style="flex:1">${esEdicion ? 'Guardar cambios' : 'Crear grupo'}</button>
    </div>
  `;

  $('#amCancel').onclick = () => $('#adminModal').classList.remove('on');

  $('#amForm').onsubmit = async e => {
    e.preventDefault();
    const payload = {
      titulo: $('#grpTitulo').value.trim(),
      max_opciones: parseInt($('#grpMax').value, 10) || 1
    };

    try {
      if (esEdicion) {
        await api(`/api/menu/grupos/${grpObj.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/menu/grupos', { method: 'POST', body: JSON.stringify(payload) });
      }
      $('#adminModal').classList.remove('on');
      await Promise.all([cargarAdminMenu(), cargarMenu()]);
    } catch (err) {
      alert(err.message);
    }
  };

  $('#adminModal').classList.add('on');
}

async function desactivarGrupo(id) {
  try {
    await api(`/api/menu/grupos/${id}`, { method: 'DELETE' });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    if (err.status === 409) {
      const ok = confirm('Este grupo está asignado a productos activos.\n¿Deseas desvincularlo de esos productos y desactivarlo?');
      if (!ok) return;
      try {
        await api(`/api/menu/grupos/${id}?desvincular=true`, { method: 'DELETE' });
        await Promise.all([cargarAdminMenu(), cargarMenu()]);
      } catch (err2) {
        alert(err2.message);
      }
    } else {
      alert(err.message);
    }
  }
}

async function reactivarGrupo(id) {
  try {
    await api(`/api/menu/grupos/${id}`, { method: 'PUT', body: JSON.stringify({ activo: true }) });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    alert(err.message);
  }
}

function abrirModalOpcion(grupoId, optObj = null) {
  const esEdicion = Boolean(optObj);
  const grupo = ADMIN_GRUPOS.find(g => g.id === grupoId);
  $('#amTitle').textContent = esEdicion ? `Editar opción (${grupo?.titulo || ''})` : `Nueva opción en ${grupo?.titulo || ''}`;

  $('#amForm').innerHTML = `
    <div class="field">
      <label for="optNombre">Nombre de la opción *</label>
      <input id="optNombre" required maxlength="120" value="${esEdicion ? optObj.nombre : ''}" placeholder="Ej. Término medio">
    </div>
    <div class="row">
      <div class="field" style="flex:1">
        <label for="optPrecio">Precio adicional (0 = Gratis)</label>
        <input id="optPrecio" type="number" required min="0" step="100" value="${esEdicion ? optObj.precio : 0}">
      </div>
      <div class="field" style="flex:1">
        <label for="optPosicion">Posición</label>
        <input id="optPosicion" type="number" min="0" value="${esEdicion ? optObj.posicion : (grupo?.opciones?.length || 0)}">
      </div>
    </div>
    <div class="row" style="margin-top:6px">
      <button type="button" class="btn ghost" id="amCancel" style="flex:1">Cancelar</button>
      <button type="submit" class="btn ok" style="flex:1">${esEdicion ? 'Guardar cambios' : 'Agregar opción'}</button>
    </div>
  `;

  $('#amCancel').onclick = () => $('#adminModal').classList.remove('on');

  $('#amForm').onsubmit = async e => {
    e.preventDefault();
    const payload = {
      nombre: $('#optNombre').value.trim(),
      precio: parseInt($('#optPrecio').value, 10) || 0,
      posicion: parseInt($('#optPosicion').value, 10) || 0
    };

    try {
      if (esEdicion) {
        await api(`/api/menu/opciones/${optObj.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api(`/api/menu/grupos/${grupoId}/opciones`, { method: 'POST', body: JSON.stringify(payload) });
      }
      $('#adminModal').classList.remove('on');
      await Promise.all([cargarAdminMenu(), cargarMenu()]);
    } catch (err) {
      alert(err.message);
    }
  };

  $('#adminModal').classList.add('on');
}

async function desactivarOpcion(id) {
  if (!confirm('¿Desactivar esta opción?')) return;
  try {
    await api(`/api/menu/opciones/${id}`, { method: 'DELETE' });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    alert(err.message);
  }
}

async function reactivarOpcion(id) {
  try {
    await api(`/api/menu/opciones/${id}`, { method: 'PUT', body: JSON.stringify({ activo: true }) });
    await Promise.all([cargarAdminMenu(), cargarMenu()]);
  } catch (err) {
    alert(err.message);
  }
}

/* ---------- Eventos de Administración ---------- */
$('#openAdminMenu').onclick = () => {
  adminTab = 'cats';
  $$('[data-admin-tab]').forEach(b => b.classList.toggle('on', b.dataset.adminTab === 'cats'));
  cargarAdminMenu();
  go('admin-menu');
};
$('#backToMenu').onclick = () => {
  cargarMenu();
  go('menu');
};
$('#btnAdminNew').onclick = () => {
  if (adminTab === 'cats') abrirModalCategoria(null);
  else if (adminTab === 'prods') abrirModalProducto(null);
  else abrirModalGrupo(null);
};
$('#chkInactivos').onchange = cargarAdminMenu;
$('#adminCatFilter').onchange = renderAdminProductos;
$('#adminProdSearch').oninput = renderAdminProductos;
$('#amClose').onclick = () => $('#adminModal').classList.remove('on');
$('#adminModal').onclick = e => { if (e.target.id === 'adminModal') $('#adminModal').classList.remove('on'); };

$$('[data-admin-tab]').forEach(b => b.onclick = () => {
  adminTab = b.dataset.adminTab;
  $$('[data-admin-tab]').forEach(x => x.classList.toggle('on', x === b));
  renderAdminView();
});

$('#adminContent').onclick = e => {
  // Categorías
  const editCat = e.target.closest('[data-edit-cat]');
  if (editCat) {
    const c = ADMIN_MENU.find(x => x.id === +editCat.dataset.editCat);
    if (c) abrirModalCategoria(c);
    return;
  }
  const delCat = e.target.closest('[data-del-cat]');
  if (delCat) return desactivarCategoria(+delCat.dataset.delCat);
  const actCat = e.target.closest('[data-act-cat]');
  if (actCat) return reactivarCategoria(+actCat.dataset.actCat);

  // Productos
  const editProd = e.target.closest('[data-edit-prod]');
  if (editProd) {
    const p = ADMIN_MENU.flatMap(c => c.productos || []).find(x => x.id === +editProd.dataset.editProd);
    if (p) abrirModalProducto(p);
    return;
  }
  const delProd = e.target.closest('[data-del-prod]');
  if (delProd) return desactivarProducto(+delProd.dataset.delProd);
  const actProd = e.target.closest('[data-act-prod]');
  if (actProd) return reactivarProducto(+actProd.dataset.actProd);

  // Grupos
  const addOpt = e.target.closest('[data-add-opt]');
  if (addOpt) return abrirModalOpcion(+addOpt.dataset.addOpt, null);
  const editGrp = e.target.closest('[data-edit-grp]');
  if (editGrp) {
    const g = ADMIN_GRUPOS.find(x => x.id === +editGrp.dataset.editGrp);
    if (g) abrirModalGrupo(g);
    return;
  }
  const delGrp = e.target.closest('[data-del-grp]');
  if (delGrp) return desactivarGrupo(+delGrp.dataset.delGrp);
  const actGrp = e.target.closest('[data-act-grp]');
  if (actGrp) return reactivarGrupo(+actGrp.dataset.actGrp);

  // Opciones individuales
  const editOpt = e.target.closest('[data-edit-opt]');
  if (editOpt) {
    const grpId = +editOpt.dataset.grupoId;
    const g = ADMIN_GRUPOS.find(x => x.id === grpId);
    const o = g?.opciones?.find(x => x.id === +editOpt.dataset.editOpt);
    if (o) abrirModalOpcion(grpId, o);
    return;
  }
  const delOpt = e.target.closest('[data-del-opt]');
  if (delOpt) return desactivarOpcion(+delOpt.dataset.delOpt);
  const actOpt = e.target.closest('[data-act-opt]');
  if (actOpt) return reactivarOpcion(+actOpt.dataset.actOpt);
};

/* ---------- Revisión de pedido ---------- */
let REVISION = { modo: 'draft', pedidoId: null };

function renderRevision() {
  const u = getUsuarioActual();
  const esDraft = REVISION.modo === 'draft';
  const p = esDraft ? null : PEDIDOS_API.find(x => x.id === REVISION.pedidoId);
  if (!esDraft && !p) { cargarPedidosAPI(); go('orders'); return; }

  const lineas = esDraft
    ? (draft?.lines || []).map((l, i) => ({ id: i, cantidad: l.qty, nombre: l.name, opciones: l.opts || [], observacion: l.obs || '', precio_unitario: l.unit, subtotal: l.unit * l.qty, activa: true }))
    : p.lineas;
  const activas = lineas.filter(l => l.activa);
  const total = activas.reduce((acc, l) => acc + l.subtotal, 0);
  const items = activas.reduce((acc, l) => acc + l.cantidad, 0);
  const mesa = esDraft ? $('#draftMesa').value : p.mesa_numero;
  const enviado = !esDraft && p.confirmado;
  const cancelado = !esDraft && p.estado === 'CANCELADO';
  const pagado = !esDraft && p.estado === 'PAGADO';
  const editable = !cancelado && !pagado && (esDraft || !enviado || u?.rol === 'ADMINISTRADOR');

  $('#dh').className = 'dh' + (pagado ? ' paid' : '');
  $('#dh').innerHTML = `<span>${esDraft ? `Nuevo pedido · Mesa ${mesa}` : etiquetaCuenta(mesa, p.cuenta_id, p.id)}${esDraft ? '' : ` · ${p.estado}`}</span><button id="dx" aria-label="Cerrar">✕</button>`;
  $('#dx').onclick = () => go(esDraft ? 'menu' : 'orders');

  $('#items').innerHTML = lineas.length ? lineas.map(l => {
    const anulada = !l.activa;
    const detalle = [(l.opciones || []).join(', '), l.observacion].filter(Boolean).map(esc).join(' · ');
    return `<div class="line" style="${anulada ? 'opacity:.55' : ''}">
      <div><span style="${anulada ? 'text-decoration:line-through' : ''}">${l.cantidad} × ${esc(l.nombre)}</span>
        ${detalle ? `<small>${detalle}</small>` : ''}
        <small>${money(l.precio_unitario)} c/u${anulada && l.motivo_cancelacion ? ` · Cancelado: ${esc(l.motivo_cancelacion)}` : ''}</small></div>
      <div style="display:flex;align-items:center">${anulada ? '' : money(l.subtotal)}
        ${editable && !anulada ? `<button data-qty="${l.id}" data-nueva="${l.cantidad - 1}" aria-label="Quitar una unidad" ${l.cantidad <= 1 ? 'disabled' : ''}>−</button><button data-qty="${l.id}" data-nueva="${l.cantidad + 1}" aria-label="Agregar una unidad" ${l.cantidad >= MAX_CANTIDAD ? 'disabled' : ''} title="Máximo ${MAX_CANTIDAD} unidades por producto">+</button>` : ''}
        ${editable && !anulada ? `<button data-rm="${l.id}" aria-label="Quitar ${esc(l.nombre)}">✕</button>` : ''}</div>
    </div>`;
  }).join('') : '<div class="empty">El pedido está vacío. Vuelve al menú para agregar productos.</div>';

  $('#subLbl').textContent = `Subtotal productos (${items})`;
  $('#sub').textContent = total.toLocaleString('es-CO');
  $('#total').textContent = money(total);
  $('#paidTag').textContent = esDraft ? 'Sin enviar' : (pagado ? 'Pagado' : cancelado ? 'Cancelado' : enviado ? 'Enviado a cocina' : 'Borrador');
  $('#paidTag').className = 'tag ' + (pagado ? 'g' : 'w');
  $('#accept').style.display = (esDraft || (!enviado && !cancelado && !pagado)) ? '' : 'none';
  $('#cancel').style.display = cancelado || pagado || (enviado && u?.rol === 'MESERO') ? 'none' : '';
  $('#cancel').textContent = esDraft ? 'Descartar' : 'Cancelar pedido';
  $('#revAdd').style.display = cancelado || pagado ? 'none' : '';

  $('#items').onclick = async e => {
    const q = e.target.closest('[data-qty]');
    if (q) {
      const nueva = +q.dataset.nueva;
      if (nueva < 1 || nueva > MAX_CANTIDAD) return;
      if (esDraft) {
        draft.lines[+q.dataset.qty].qty = nueva;
        renderRevision();
        return;
      }
      try {
        const upd = await api(`/api/pedidos/${p.id}/lineas/${+q.dataset.qty}`, {
          method: 'PATCH',
          body: JSON.stringify({ cantidad: nueva })
        });
        const i = PEDIDOS_API.findIndex(x => x.id === upd.id);
        if (i >= 0) PEDIDOS_API[i] = upd;
        await Promise.all([cargarPedidosAPI(), cargarMesas()]);
        renderRevision();
      } catch (err) {
        alert(err.message);
      }
      return;
    }
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    if (esDraft) {
      draft.lines.splice(+b.dataset.rm, 1);
      renderRevision();
      return;
    }
    let motivo = '';
    if (enviado) {
      const r = prompt('Motivo de la cancelación del plato:');
      if (r === null) return;
      motivo = r.trim();
    }
    try {
      const upd = await api(`/api/pedidos/${p.id}/lineas/${+b.dataset.rm}?motivo=${encodeURIComponent(motivo)}`, { method: 'DELETE' });
      const i = PEDIDOS_API.findIndex(x => x.id === upd.id);
      if (i >= 0) PEDIDOS_API[i] = upd;
      await Promise.all([cargarPedidosAPI(), cargarMesas()]);
      if (upd.estado === 'CANCELADO') go('orders'); else renderRevision();
    } catch (err) {
      alert(err.message);
    }
  };

  $('#revAdd').onclick = () => {
    if (!esDraft) {
      if (!draft) draft = { t: Date.now(), lines: [], paid: false };
      $('#draftMesa').value = String(p.mesa_numero);
      mesaManual = true;
      actualizarAvisoMesa();
    }
    renderMenu();
    go('menu');
  };

  $('#cancel').onclick = async () => {
    if (esDraft) {
      if (!confirm('¿Descartar este pedido sin enviar?')) return;
      draft = null;
      mesaManual = false;
      renderMenu();
      go('menu');
      return;
    }
    const motivo = prompt('Motivo de cancelación del pedido (opcional):');
    if (motivo === null) return;
    try {
      await api(`/api/pedidos/${p.id}?motivo=${encodeURIComponent(motivo.trim())}`, { method: 'DELETE' });
      await Promise.all([cargarPedidosAPI(), cargarMesas()]);
      go('orders');
    } catch (err) {
      alert(err.message);
    }
  };

  $('#accept').onclick = async () => {
    if (esDraft) {
      if (!activas.length) { alert('Agrega al menos un producto.'); return; }
      await enviarBorrador();
      return;
    }
    try {
      await api(`/api/pedidos/${p.id}/confirmar`, { method: 'POST' });
      await Promise.all([cargarPedidosAPI(), cargarMesas()]);
      go('orders');
    } catch (err) {
      alert(err.message);
    }
  };
}

/* ---------- GESTIÓN DE USUARIOS (Administración) ---------- */
let ADMIN_USERS = [];

async function cargarUsuarios() {
  try {
    ADMIN_USERS = await api('/api/usuarios');
    renderUsuarios();
  } catch (e) {
    $('#usersList').innerHTML = `<div class="empty" style="color:var(--bad)">Error: ${e.message}</div>`;
  }
}

function renderUsuarios() {
  if (!ADMIN_USERS.length) {
    $('#usersList').innerHTML = '<div class="empty">No hay usuarios registrados.</div>';
    return;
  }

  $('#usersList').innerHTML = ADMIN_USERS.map(u => `
    <div class="admin-card ${u.activo ? '' : 'inactive'}">
      <div class="row">
        <div>
          <b>${u.nombre}</b>
          <small style="color:var(--mut);display:block">@${u.usuario}</small>
        </div>
        <span class="tag ${u.activo ? 'g' : 'w'}">${u.activo ? 'Activo' : 'Inactivo'}</span>
      </div>
      <div class="row" style="font-size:13px;color:var(--mut)">
        <span>Rol: <b>${ROLES_LABEL[u.rol] || u.rol}</b></span>
        <span>${u.area ? `Área: <b>${AREAS_LABEL[u.area] || u.area}</b>` : ''}</span>
      </div>
      <div class="admin-actions">
        <button class="btn ghost sm" data-edit-user="${u.id}">Editar</button>
        ${u.activo
          ? `<button class="btn bad sm" data-toggle-user="${u.id}" data-next="false">Desactivar</button>`
          : `<button class="btn ok sm" data-toggle-user="${u.id}" data-next="true">Reactivar</button>`
        }
      </div>
    </div>
  `).join('');
}

function abrirModalUsuario(userObj = null) {
  const esEdicion = Boolean(userObj);
  $('#amTitle').textContent = esEdicion ? `Editar usuario: ${userObj.nombre}` : 'Nuevo usuario';

  $('#amForm').innerHTML = `
    <div class="field">
      <label for="usrNombre">Nombre completo *</label>
      <input id="usrNombre" required maxlength="120" value="${esEdicion ? userObj.nombre : ''}" placeholder="Ej. Carlos Pérez">
    </div>
    <div class="field">
      <label for="usrLogin">Usuario (login) *</label>
      <input id="usrLogin" required minlength="3" maxlength="60" value="${esEdicion ? userObj.usuario : ''}" ${esEdicion ? 'disabled' : ''} placeholder="Ej. mesero3">
    </div>
    <div class="field">
      <label for="usrPass">${esEdicion ? 'Nueva contraseña (dejar vacío para mantener)' : 'Contraseña *'}</label>
      <input id="usrPass" type="password" ${esEdicion ? '' : 'required'} minlength="4" maxlength="100" placeholder="Mínimo 4 caracteres">
    </div>
    <div class="field">
      <label for="usrRol">Rol *</label>
      <select id="usrRol" required>
        <option value="MESERO" ${userObj?.rol === 'MESERO' ? 'selected' : ''}>Mesero</option>
        <option value="CAJERA" ${userObj?.rol === 'CAJERA' ? 'selected' : ''}>Cajera</option>
        <option value="ENCARGADO_AREA" ${userObj?.rol === 'ENCARGADO_AREA' ? 'selected' : ''}>Encargado de área</option>
        <option value="PATINADOR" ${userObj?.rol === 'PATINADOR' ? 'selected' : ''}>Patinador</option>
        <option value="ADMINISTRADOR" ${userObj?.rol === 'ADMINISTRADOR' ? 'selected' : ''}>Administrador</option>
      </select>
    </div>
    <div class="field" id="usrAreaWrap" style="display:${userObj?.rol === 'ENCARGADO_AREA' ? 'block' : 'none'}">
      <label for="usrArea">Área asignada *</label>
      <select id="usrArea">
        <option value="PARRILLA" ${userObj?.area === 'PARRILLA' ? 'selected' : ''}>Parrilla</option>
        <option value="SOPAS_ENTRADAS" ${userObj?.area === 'SOPAS_ENTRADAS' ? 'selected' : ''}>Sopas y Entradas</option>
        <option value="BEBIDAS" ${userObj?.area === 'BEBIDAS' ? 'selected' : ''}>Bebidas</option>
      </select>
    </div>
    <div class="row" style="margin-top:6px">
      <button type="button" class="btn ghost" id="amCancel" style="flex:1">Cancelar</button>
      <button type="submit" class="btn ok" style="flex:1">${esEdicion ? 'Guardar cambios' : 'Crear usuario'}</button>
    </div>
  `;

  $('#usrRol').onchange = e => {
    $('#usrAreaWrap').style.display = e.target.value === 'ENCARGADO_AREA' ? 'block' : 'none';
  };
  $('#amCancel').onclick = () => $('#adminModal').classList.remove('on');

  $('#amForm').onsubmit = async e => {
    e.preventDefault();
    const rol = $('#usrRol').value;
    const area = rol === 'ENCARGADO_AREA' ? $('#usrArea').value : null;
    const pass = $('#usrPass').value;

    try {
      if (esEdicion) {
        const payload = { nombre: $('#usrNombre').value.trim(), rol, area };
        if (pass) payload.contrasena = pass;
        await api(`/api/usuarios/${userObj.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        const payload = {
          nombre: $('#usrNombre').value.trim(),
          usuario: $('#usrLogin').value.trim(),
          contrasena: pass,
          rol,
          area,
          activo: true
        };
        await api('/api/usuarios', { method: 'POST', body: JSON.stringify(payload) });
      }
      $('#adminModal').classList.remove('on');
      await cargarUsuarios();
    } catch (err) {
      alert(err.message);
    }
  };

  $('#adminModal').classList.add('on');
}

$('#btnNewUser').onclick = () => abrirModalUsuario(null);
$('#usersList').onclick = async e => {
  const editBtn = e.target.closest('[data-edit-user]');
  if (editBtn) {
    const u = ADMIN_USERS.find(x => x.id === +editBtn.dataset.editUser);
    if (u) abrirModalUsuario(u);
    return;
  }
  const toggleBtn = e.target.closest('[data-toggle-user]');
  if (toggleBtn) {
    const id = +toggleBtn.dataset.toggleUser;
    const activo = toggleBtn.dataset.next === 'true';
    if (!activo && !confirm('¿Desactivar este usuario? No podrá iniciar sesión.')) return;
    try {
      await api(`/api/usuarios/${id}`, { method: 'PUT', body: JSON.stringify({ activo }) });
      await cargarUsuarios();
    } catch (err) {
      alert(err.message);
    }
  }
};
/* ---------- CUENTAS, CAJA, RECIBOS Y REPORTES ---------- */
let CUENTAS_API = [];

async function cargarCuentas(opts = {}) {
  const u = getUsuarioActual();
  if (!u || !['CAJERA', 'ADMINISTRADOR'].includes(u.rol)) return;
  const estado = $('#cajaEstadoFilter')?.value ?? 'ABIERTA';
  const qs = estado ? `?estado=${encodeURIComponent(estado)}` : '';
  const url = `/api/cuentas${qs}`;
  try {
    const datos = await pedirRecurso('cuentas', url, opts);
    if (datos === undefined || !hayCambios('cuentas', url, datos, opts)) return;
    CUENTAS_API = datos;
    renderCuentas();
  } catch (e) {
    if (opts.silencioso) {
      console.warn('No se pudieron actualizar las cuentas:', e.message);
      return;
    }
    $('#cuentasList').innerHTML = `<div class="empty" style="color:var(--bad)">Error: ${esc(e.message)}</div>`;
  }
}

function renderCuentas() {
  const u = getUsuarioActual();
  if (!CUENTAS_API.length) {
    $('#cuentasList').innerHTML = '<div class="empty">No hay cuentas en este filtro.</div>';
    return;
  }

  $('#cuentasList').innerHTML = CUENTAS_API.map(c => {
    const esAbierta = c.estado === 'ABIERTA';
    const esCancelada = c.estado === 'CANCELADA';
    const monto = c.total_cobrado ?? c.total ?? 0;
    const sinPagos = !(c.pagos || []).length;
    const pedidos = (c.pedidos || []).filter(p => p.confirmado || p.estado === 'CANCELADO');
    const detalle = pedidos.map(p => {
      const cancelable = esAbierta && sinPagos && p.estado !== 'CANCELADO';
      return `<div style="margin-top:6px">
        <div class="row">
          <small style="color:var(--mut)">${etiquetaCuenta(p.mesa_numero, p.cuenta_id, p.id)} · ${esc(p.mesero?.nombre || '')} · ${p.estado}${p.estado === 'CANCELADO' && p.motivo_cancelacion ? ` · ${esc(p.motivo_cancelacion)}` : ''}</small>
          ${cancelable ? `<button class="btn bad sm" data-caja-cancelar-pedido="${p.id}">Cancelar pedido</button>` : ''}
        </div>
        ${htmlLineas(p.lineas, cancelable ? p.id : null)}
      </div>`;
    }).join('');
    const pagosHtml = (c.pagos || []).map(pg =>
      `<div>${pg.metodo}: ${money(pg.monto)}${pg.cambio ? ` · cambio ${money(pg.cambio)}` : ''} <small style="color:var(--mut)">${pg.numero_recibo}</small></div>`
    ).join('');
    return `
      <div class="order ${esAbierta ? '' : 'paid'}" style="${esCancelada ? 'opacity:.65;border-left-color:var(--bad)' : ''}">
        <div class="row">
          <b>${etiquetaCuenta(c.mesa_numero, c.id)}</b>
          <span>${money(monto)}</span>
        </div>
        <div class="row">
          <span>
            <span class="tag ${esAbierta ? 'w' : 'g'}">${c.estado}</span>
            ${c.enviada_caja_en ? '<span class="tag">En caja</span>' : ''}
          </span>
          <small style="color:var(--mut)">${esAbierta && c.pagado ? `Pagado ${money(c.pagado)} · Saldo ${money(c.saldo)}` : ''}</small>
        </div>
        ${detalle}
        ${pagosHtml ? `<div style="font-size:13px;margin-top:6px">${pagosHtml}</div>` : ''}
        <div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">
          ${esAbierta && c.saldo > 0 ? `<button class="btn ok sm" data-cobrar-cuenta="${c.id}">Cobrar</button>` : ''}
          ${(c.pagos || []).length ? `<button class="btn ghost sm" data-recibo-cuenta="${c.id}">Ver recibo</button>` : ''}
          ${c.estado === 'PAGADA' ? `<button class="btn sm" data-factura-cuenta="${c.id}">Imprimir factura</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

$('#cajaEstadoFilter').onchange = () => cargarCuentas();
$('#btnRefreshCuentas').onclick = () => cargarCuentas({ forzar: true });

function imprimirTextoTicket(texto) {
  const marco = document.createElement('iframe');
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(marco);
  const doc = marco.contentWindow.document;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:80mm auto;margin:4mm}body{margin:0}pre{font:12px/1.35 'Courier New',monospace;margin:0;white-space:pre}</style></head><body><pre>${esc(texto)}</pre></body></html>`);
  doc.close();
  marco.contentWindow.focus();
  marco.contentWindow.print();
  setTimeout(() => marco.remove(), 2000);
}

async function abrirFactura(cuentaId) {
  let f;
  try {
    f = await api(`/api/cuentas/${cuentaId}/factura`, { method: 'POST' });
  } catch (err) {
    alert(err.message);
    return;
  }
  $('#amTitle').textContent = `Factura ${f.numero_factura}`;
  $('#amForm').innerHTML = `
    <pre style="font:12px/1.35 'Courier New',monospace;white-space:pre;overflow-x:auto;margin:0;padding:10px;background:var(--card);border:1px solid var(--line);border-radius:8px">${esc(f.texto)}</pre>
    ${f.archivo ? `<small style="color:var(--mut)">Guardada en ${esc(f.archivo)}</small>` : ''}
    <div class="row" style="margin-top:6px;gap:6px">
      <button type="button" class="btn ghost" id="facCerrar" style="flex:1">Cerrar</button>
      <button type="button" class="btn ghost" id="facDescargar" style="flex:1">Descargar</button>
      <button type="button" class="btn ok" id="facImprimir" style="flex:1">Imprimir</button>
    </div>
  `;
  $('#amForm').onsubmit = ev => ev.preventDefault();
  $('#facCerrar').onclick = () => $('#adminModal').classList.remove('on');
  $('#facImprimir').onclick = () => imprimirTextoTicket(f.texto);
  $('#facDescargar').onclick = () => {
    const url = URL.createObjectURL(new Blob([f.texto], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${f.numero_factura}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  $('#adminModal').classList.add('on');
}

function abrirModalCobro(cuentaId) {
  const c = CUENTAS_API.find(x => x.id === cuentaId);
  if (!c) return;
  const saldo = c.saldo;
  $('#amTitle').textContent = `Cobrar · ${etiquetaCuenta(c.mesa_numero, c.id)}`;
  const pagosHtml = (c.pagos || []).map(pg => `<div>${pg.metodo}: ${money(pg.monto)}${pg.cambio ? ` (cambio ${money(pg.cambio)})` : ''}</div>`).join('');
  $('#amForm').innerHTML = `
    <div class="order">
      <div class="row"><span>Total</span><b>${money(c.total)}</b></div>
      <div class="row"><span>Pagado</span><b>${money(c.pagado)}</b></div>
      <div class="row"><span>Saldo</span><b>${money(saldo)}</b></div>
      ${pagosHtml ? `<div style="font-size:12px;color:var(--mut)">${pagosHtml}</div>` : ''}
    </div>
    <div class="field">
      <label for="pagoMetodo">Método de pago</label>
      <select id="pagoMetodo">
        <option value="EFECTIVO">Efectivo</option>
        <option value="TARJETA">Tarjeta</option>
        <option value="TRANSFERENCIA">Transferencia</option>
      </select>
    </div>
    <div class="field">
      <label for="pagoValor">Valor recibido (COP)</label>
      <input id="pagoValor" type="number" min="1" step="1" value="${saldo}" required>
    </div>
    <div id="pagoSugerencias" class="row" style="gap:6px;flex-wrap:wrap"></div>
    <div id="pagoInfo" style="font-size:14px;font-weight:600"></div>
    <div class="row" style="margin-top:6px">
      <button type="button" class="btn ghost" id="amCancel" style="flex:1">Cerrar</button>
      <button type="submit" class="btn ok" id="pagoOk" style="flex:1">Registrar pago</button>
    </div>
  `;

  const actualizar = () => {
    const efectivo = $('#pagoMetodo').value === 'EFECTIVO';
    const valor = parseInt($('#pagoValor').value, 10) || 0;
    const info = $('#pagoInfo');
    let invalido = valor <= 0;
    if (valor <= 0) {
      info.style.color = 'var(--bad)';
      info.textContent = 'Ingresa un valor mayor que cero';
    } else if (valor >= saldo) {
      if (!efectivo && valor > saldo) {
        invalido = true;
        info.style.color = 'var(--bad)';
        info.textContent = `Solo el efectivo admite cambio. El máximo es ${money(saldo)}`;
      } else {
        info.style.color = 'var(--ok)';
        info.textContent = efectivo && valor > saldo ? `Cambio a devolver: ${money(valor - saldo)}` : 'Cubre el saldo completo';
      }
    } else {
      info.style.color = 'var(--warn)';
      info.textContent = `Pago parcial · quedará un saldo de ${money(saldo - valor)}`;
    }
    $('#pagoOk').disabled = invalido;

    const redondeos = [1000, 5000, 10000, 50000, 100000].map(b => Math.ceil(saldo / b) * b);
    const sugeridos = efectivo ? [...new Set([saldo, ...redondeos])].sort((a, b) => a - b).slice(0, 4) : [saldo];
    $('#pagoSugerencias').innerHTML = sugeridos.map(v =>
      `<button type="button" class="chip" data-sugerido="${v}">${v === saldo ? 'Exacto ' : ''}${money(v)}</button>`
    ).join('');
  };

  $('#pagoMetodo').onchange = actualizar;
  $('#pagoValor').oninput = actualizar;
  $('#pagoSugerencias').onclick = e => {
    const b = e.target.closest('[data-sugerido]');
    if (!b) return;
    $('#pagoValor').value = b.dataset.sugerido;
    actualizar();
  };
  $('#amCancel').onclick = () => $('#adminModal').classList.remove('on');
  $('#amForm').onsubmit = async ev => {
    ev.preventDefault();
    try {
      const rec = await api(`/api/cuentas/${cuentaId}/pagar`, {
        method: 'POST',
        body: JSON.stringify({
          metodo: $('#pagoMetodo').value,
          valor: parseInt($('#pagoValor').value, 10)
        })
      });
      const ultimo = rec.pagos[rec.pagos.length - 1];
      await Promise.all([cargarCuentas(), cargarMesas()]);
      if (rec.saldo > 0) {
        alert(`Pago parcial registrado: ${money(ultimo.monto)}\nSaldo pendiente: ${money(rec.saldo)}`);
        abrirModalCobro(cuentaId);
      } else {
        if (ultimo.cambio) alert(`Cambio a devolver: ${money(ultimo.cambio)}`);
        await abrirFactura(cuentaId);
      }
    } catch (err) {
      alert(err.message);
    }
  };
  actualizar();
  $('#adminModal').classList.add('on');
}

$('#cuentasList').onclick = async e => {
  const btnCobrar = e.target.closest('[data-cobrar-cuenta]');
  if (btnCobrar) {
    abrirModalCobro(+btnCobrar.dataset.cobrarCuenta);
    return;
  }

  const btnCantidad = e.target.closest('[data-qty-linea]');
  if (btnCantidad) {
    const nueva = +btnCantidad.dataset.nueva;
    if (nueva < 1 || nueva > MAX_CANTIDAD) return;
    try {
      await api(`/api/pedidos/${+btnCantidad.dataset.pedido}/lineas/${+btnCantidad.dataset.qtyLinea}`, {
        method: 'PATCH',
        body: JSON.stringify({ cantidad: nueva })
      });
      await Promise.all([cargarCuentas(), cargarMesas()]);
    } catch (err) {
      alert(err.message);
    }
    return;
  }

  const btnCancelarPedido = e.target.closest('[data-caja-cancelar-pedido]');
  if (btnCancelarPedido) {
    const motivo = prompt('Motivo de la cancelación del pedido:');
    if (motivo === null) return;
    try {
      await api(`/api/pedidos/${+btnCancelarPedido.dataset.cajaCancelarPedido}?motivo=${encodeURIComponent(motivo.trim())}`, { method: 'DELETE' });
      await Promise.all([cargarCuentas(), cargarMesas()]);
    } catch (err) {
      alert(err.message);
    }
    return;
  }

  const btnQuitar = e.target.closest('[data-cancelar-linea]');
  if (btnQuitar) {
    const motivo = prompt('Motivo de la cancelación del plato:');
    if (motivo === null) return;
    try {
      await api(`/api/pedidos/${+btnQuitar.dataset.pedido}/lineas/${+btnQuitar.dataset.cancelarLinea}?motivo=${encodeURIComponent(motivo.trim())}`, { method: 'DELETE' });
      await Promise.all([cargarCuentas(), cargarMesas()]);
    } catch (err) {
      alert(err.message);
    }
    return;
  }

  const btnFactura = e.target.closest('[data-factura-cuenta]');
  if (btnFactura) {
    await abrirFactura(+btnFactura.dataset.facturaCuenta);
    return;
  }

  const btnRecibo = e.target.closest('[data-recibo-cuenta]');
  if (btnRecibo) {
    const cuentaId = +btnRecibo.dataset.reciboCuenta;
    try {
      const r = await api(`/api/cuentas/${cuentaId}/recibo`);
      const detalleLineas = (r.lineas || []).map(l => `${l.cantidad}x ${l.nombre} (${money(l.subtotal)})`).join('\n');
      const pagos = (r.pagos || []).map(pg => `${pg.metodo}: ${money(pg.monto)}${pg.cambio ? ` (cambio ${money(pg.cambio)})` : ''}`).join('\n');
      alert(
        `Recibo: ${r.numero_recibo}\nMesa: ${r.mesa_numero}\nTotal: ${money(r.total)} · Pagado: ${money(r.pagado)} · Saldo: ${money(r.saldo)}\n\n${pagos}\n\n${detalleLineas}`
      );
    } catch (err) {
      alert(err.message);
    }
  }
};

function inicializarFechasReporte() {
  const hoy = new Date().toLocaleDateString('en-CA');
  if ($('#repDesde') && !$('#repDesde').value) $('#repDesde').value = hoy;
  if ($('#repHasta') && !$('#repHasta').value) $('#repHasta').value = hoy;
}

async function cargarReportes() {
  inicializarFechasReporte();
  const desde = $('#repDesde')?.value;
  const hasta = $('#repHasta')?.value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const qsTop = (qs ? qs + '&' : '?') + 'limite=10';

  try {
    const [ventas, prodData, detalle, canc] = await Promise.all([
      api(`/api/reportes/ventas${qs}`),
      api(`/api/reportes/productos${qsTop}`),
      api(`/api/reportes/ventas/detalle${qs}`),
      api(`/api/reportes/cancelaciones${qs}`)
    ]);

    const metodosHtml = (ventas.por_metodo || [])
      .map(m => `<div>${m.metodo}: <b>${money(m.total)}</b> (${m.cuentas})</div>`)
      .join('');
    const topHtml = (prodData.productos || [])
      .map(p => `<div>${p.cantidad}x ${esc(p.producto)} — <b>${money(p.total)}</b></div>`)
      .join('');

    const historialHtml = (detalle.pedidos || []).map(p => `
      <div style="border-top:1px solid var(--line);padding:8px 0">
        <div class="row"><b>Pedido #${p.pedido_id} · Mesa ${p.mesa_numero}</b><span>${money(p.total)}</span></div>
        <small style="color:var(--mut)">${esc(p.mesero)} · ${fechaHora(p.pagado_en)} · ${(p.pagos || []).map(pg => `${pg.metodo} ${money(pg.monto)}`).join(' + ')}</small>
        ${htmlLineas(p.lineas)}
      </div>`).join('');

    const cancHtml = (canc.pedidos || []).map(p => `
      <div style="border-top:1px solid var(--line);padding:8px 0">
        <div class="row"><b>Pedido #${p.pedido_id} · Mesa ${p.mesa_numero}</b><span style="color:var(--bad)">${money(p.total_cancelado)}</span></div>
        <small style="color:var(--mut)">${esc(p.mesero)}${p.pedido_cancelado ? ` · Pedido cancelado${p.motivo_pedido ? `: ${esc(p.motivo_pedido)}` : ''}` : ' · Platos cancelados'}</small>
        <div style="font-size:13px;display:grid;gap:3px;margin-top:4px">${p.platos.map(pl =>
          `<div>${pl.cantidad}× ${esc(pl.nombre)} — ${money(pl.subtotal)}<br><small style="color:var(--mut)">${pl.motivo ? esc(pl.motivo) : 'Sin motivo'} · ${esc(pl.cancelada_por)} · ${fechaHora(pl.cancelada_en)}</small></div>`
        ).join('')}</div>
      </div>`).join('');

    $('#reportesResumen').innerHTML = `
      <div class="order paid">
        <div class="row"><b>Ventas totales</b><span>${money(ventas.total_ventas)}</span></div>
        <small style="color:var(--mut)">Cuentas pagadas: ${ventas.cuentas_pagadas} · Ticket promedio: ${money(ventas.ticket_promedio)}</small>
      </div>
      <div class="order">
        <b>Por método de pago</b>
        <div style="font-size:13px;display:grid;gap:4px">${metodosHtml || 'Sin ventas'}</div>
      </div>
      <div class="order">
        <b>Top productos vendidos</b>
        <div style="font-size:13px;display:grid;gap:4px">${topHtml || 'Sin productos'}</div>
      </div>
      <div class="order">
        <div class="row"><b>Historial de ventas por pedido</b><span>${money(detalle.total)}</span></div>
        ${historialHtml || '<small style="color:var(--mut)">Sin ventas en el rango</small>'}
      </div>
      <div class="order" style="border-left-color:var(--bad)">
        <div class="row"><b>Cancelaciones</b><span style="color:var(--bad)">${money(canc.total_cancelado)}</span></div>
        <small style="color:var(--mut)">${canc.platos_cancelados} plato(s) cancelado(s)</small>
        ${cancHtml || '<small style="color:var(--mut)">Sin cancelaciones en el rango</small>'}
      </div>
    `;
  } catch (e) {
    $('#reportesResumen').innerHTML = `<div class="empty" style="color:var(--bad)">Error: ${esc(e.message)}</div>`;
  }
}

$('#btnRunReportes').onclick = () => cargarReportes();

/* ---------- Navegación inferior ---------- */
$$('nav button[data-go]').forEach(b => b.onclick = () => {
  const t = b.dataset.go;
  if (t === 'orders') { cargarPedidosAPI(); go('orders'); }
  else if (t === 'menu') { if (!draft) draft = { t: Date.now(), lines: [], paid: false }; renderMenu(); go('menu'); }
  else if (t === 'users') { cargarUsuarios(); go('users'); }
  else if (t === 'sales') { cargarCuentas(); go('sales'); }
  else if (t === 'reports') { cargarReportes(); go('reports'); }
  else if (t === 'kds') { cargarComandas(); go('kds'); }
});

/* ---------- MESAS, PEDIDOS REALES, KDS Y SSE ---------- */
let MESAS = [];
let mesaManual = false;
let PEDIDOS_API = [];
let COMANDAS_API = [];
let kdsEstadoFiltro = '';

function renderChipsKds() {
  const u = getUsuarioActual();
  const chips = $('#kdsEstadoChips');
  if (!chips) return;
  if (u?.rol === 'PATINADOR') {
    kdsEstadoFiltro = 'LISTO';
    chips.innerHTML = `
      <button class="chip on" data-kds-estado="LISTO">Por entregar</button>
      <button class="chip" data-kds-estado="ENTREGADO">Entregadas</button>
      <button class="chip" data-kds-estado="">Todas</button>`;
    return;
  }
  kdsEstadoFiltro = '';
  chips.innerHTML = `
    <button class="chip on" data-kds-estado="">Todas</button>
    <button class="chip" data-kds-estado="PENDIENTE">Pendiente</button>
    <button class="chip" data-kds-estado="EN_PREPARACION">En preparación</button>
    <button class="chip" data-kds-estado="LISTO">Listo</button>
    <button class="chip" data-kds-estado="ENTREGADO">Entregado</button>`;
}
function actualizarAvisoMesa() {
  const aviso = $('#mesaAviso');
  const sel = $('#draftMesa');
  if (!aviso || !sel) return;
  const m = MESAS.find(x => String(x.numero) === sel.value);
  if (m && m.ocupada) {
    aviso.style.display = '';
    aviso.textContent = `Mesa ${m.numero} OCUPADA · cuenta abierta ${money(m.total_actual)} · lo que agregues se suma a esa cuenta`;
  } else {
    aviso.style.display = 'none';
  }
}

async function cargarMesas(opts = {}) {
  try {
    const datos = await pedirRecurso('mesas', '/api/mesas', opts);
    if (datos === undefined) return;
    MESAS = datos;
    const selDraft = $('#draftMesa');
    const selFilter = $('#orderMesaFilter');
    const enUso = [selDraft, selFilter].includes(document.activeElement);
    if (enUso || !hayCambios('mesas', '/api/mesas', datos, opts)) return;
    if (selDraft) {
      const previa = selDraft.value;
      selDraft.innerHTML = MESAS.map(m =>
        `<option value="${m.numero}" ${m.ocupada ? 'style="color:#c0392b;font-weight:700"' : ''}>${m.ocupada ? '🔴 ' : ''}Mesa ${m.numero}${m.ocupada ? ` · OCUPADA (${money(m.total_actual)})` : ' · libre'}</option>`
      ).join('');
      const conservar = previa && MESAS.some(m => String(m.numero) === previa);
      const libre = MESAS.find(m => !m.ocupada) || MESAS[0];
      selDraft.value = (mesaManual && conservar) ? previa : String(libre ? libre.numero : '');
      actualizarAvisoMesa();
    }
    if (selFilter) {
      const actual = selFilter.value;
      selFilter.innerHTML = '<option value="">Todas las mesas</option>' + MESAS.map(m =>
        `<option value="${m.numero}">Mesa ${m.numero}${m.ocupada ? ' · ocupada' : ''}</option>`
      ).join('');
      selFilter.value = actual;
    }
  } catch (e) {
    console.warn('No se pudieron cargar mesas:', e.message);
  }
}

$('#draftMesa').onchange = () => {
  mesaManual = true;
  actualizarAvisoMesa();
};

function refrescarRevisionAbierta() {
  if (vistaActiva() !== 'detail' || REVISION.modo !== 'pedido') return;
  if (PEDIDOS_API.some(x => x.id === REVISION.pedidoId)) renderRevision();
  else go('orders');
}

async function cargarPedidosAPI(opts = {}) {
  const u = getUsuarioActual();
  if (!u || !['MESERO', 'ADMINISTRADOR'].includes(u.rol)) return;
  const mesa = $('#orderMesaFilter')?.value;
  const qs = mesa ? `?mesa=${encodeURIComponent(mesa)}` : '';
  const url = `/api/pedidos${qs}`;
  try {
    const datos = await pedirRecurso('pedidos', url, opts);
    if (datos === undefined || !hayCambios('pedidos', url, datos, opts)) return;
    PEDIDOS_API = datos;
    renderPedidosAPI();
    refrescarRevisionAbierta();
  } catch (e) {
    if (opts.silencioso) {
      console.warn('No se pudieron actualizar los pedidos:', e.message);
      return;
    }
    $('#orderList').innerHTML = `<div class="empty" style="color:var(--bad)">Error: ${esc(e.message)}</div>`;
  }
}

function renderPedidosAPI() {
  const u = getUsuarioActual();
  if (!u || !['MESERO', 'ADMINISTRADOR'].includes(u.rol)) {
    $('#orderList').innerHTML = '<div class="empty">Usa el Tablero KDS para ver y gestionar comandas.</div>';
    return;
  }

  const pend = PEDIDOS_API.filter(p => !['PAGADO', 'CANCELADO'].includes(p.estado)).length;
  const pag = PEDIDOS_API.filter(p => p.estado === 'PAGADO').length;
  const can = PEDIDOS_API.filter(p => p.estado === 'CANCELADO').length;
  const F = [
    ['all', 'Todo', PEDIDOS_API.length],
    ['pend', 'Activos', pend],
    ['paid', 'Pagados', pag],
    ['cancel', 'Cancelados', can]
  ];
  $('#chips').innerHTML = F.map(f =>
    `<button class="chip ${filter === f[0] ? 'on' : ''}" data-f="${f[0]}">${f[1]}${f[2] ? `<i>${f[2]}</i>` : ''}</button>`
  ).join('');

  const lista = PEDIDOS_API.filter(p => {
    if (filter === 'pend') return !['PAGADO', 'CANCELADO'].includes(p.estado);
    if (filter === 'paid') return p.estado === 'PAGADO';
    if (filter === 'cancel') return p.estado === 'CANCELADO';
    return true;
  });

  const rolActual = getUsuarioActual()?.rol;
  $('#orderList').innerHTML = lista.length ? lista.map(p => {
    const esPagado = p.estado === 'PAGADO';
    const puedeCancelar = !esPagado && p.estado !== 'CANCELADO' && (rolActual !== 'MESERO' || !p.confirmado);
    const esCancelado = p.estado === 'CANCELADO';
    const itemsCount = (p.lineas || []).filter(l => l.activa).reduce((acc, l) => acc + l.cantidad, 0);
    return `
      <div class="order ${esPagado ? 'paid' : ''}" style="${esCancelado ? 'opacity:.65;border-left-color:var(--bad)' : ''}">
        <div class="row">
          <b>${etiquetaCuenta(p.mesa_numero, p.cuenta_id, p.id)}</b>
          <span>${money(p.total)}</span>
        </div>
        <div class="row">
          <span>
            <span class="tag">${p.confirmado ? 'Confirmado' : 'Borrador'}</span>
            <span class="tag ${esPagado ? 'g' : 'w'}">${p.estado}</span>
          </span>
          <small style="color:var(--mut)">${itemsCount} ítem(s) · ${esc(p.mesero?.nombre || '')}</small>
        </div>
        ${esCancelado && p.motivo_cancelacion ? `<small style="color:var(--bad)">Motivo: ${esc(p.motivo_cancelacion)}</small>` : ''}
        ${htmlLineas(p.lineas)}
        <div class="row" style="margin-top:4px;gap:6px;flex-wrap:wrap">
          ${!esCancelado ? `<button class="btn ghost sm" data-revisar-pedido="${p.id}">Revisar</button>` : ''}
          ${!p.confirmado && !esCancelado ? `<button class="btn ok sm" data-confirmar-pedido="${p.id}">Enviar a cocina</button>` : ''}
          ${p.confirmado && !esPagado && !esCancelado ? `<button class="btn ghost sm" data-enviar-caja="${p.cuenta_id}" data-mesa="${p.mesa_numero}">Enviar a caja</button>` : ''}
          ${puedeCancelar ? `<button class="btn bad sm" data-cancelar-pedido="${p.id}">Cancelar</button>` : ''}
        </div>
      </div>
    `;
  }).join('') : '<div class="empty">No hay pedidos para mostrar.</div>';
}

$('#orderMesaFilter').onchange = () => cargarPedidosAPI();

$('#orderList').onclick = async e => {
  const btnRev = e.target.closest('[data-revisar-pedido]');
  if (btnRev) {
    REVISION = { modo: 'pedido', pedidoId: +btnRev.dataset.revisarPedido };
    renderRevision();
    go('detail');
    return;
  }
  const btnCaja = e.target.closest('[data-enviar-caja]');
if (btnCaja) {
  const cuentaId = +btnCaja.dataset.enviarCaja;
  const mesaNum = btnCaja.dataset.mesa;
  try {
    await api(`/api/cuentas/${cuentaId}/enviar-caja`, { method: 'POST' });
    alert(`Cuenta de la Mesa ${mesaNum} enviada a caja.`);
    await Promise.all([cargarPedidosAPI(), cargarMesas(), cargarCuentas()]);
  } catch (err) {
    alert(err.message);
  }
  return;
}
  const btnConf = e.target.closest('[data-confirmar-pedido]');
  if (btnConf) {
    try {
      await api(`/api/pedidos/${+btnConf.dataset.confirmarPedido}/confirmar`, { method: 'POST' });
      await Promise.all([cargarPedidosAPI(), cargarMesas()]);
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  
  const btnCanc = e.target.closest('[data-cancelar-pedido]');
  if (btnCanc) {
    const id = +btnCanc.dataset.cancelarPedido;
    const motivo = prompt('Motivo de cancelación (opcional):') ?? '';
    try {
      await api(`/api/pedidos/${id}?motivo=${encodeURIComponent(motivo.trim())}`, { method: 'DELETE' });
      await Promise.all([cargarPedidosAPI(), cargarMesas()]);
    } catch (err) {
      alert(err.message);
    }
  }
};

async function enviarBorrador() {
  if (!draft || !draft.lines.length) {
    alert('Agrega al menos un producto.');
    return;
  }
  const mesaNumero = +($('#draftMesa')?.value || 1);
  const lineasPayload = draft.lines.map(l => l.producto_id == null
    ? {
        nombre: l.name,
        precio_unitario: l.unit,
        cantidad: l.qty,
        observacion: l.obs || '',
        area: l.area || 'PARRILLA'
      }
    : {
        producto_id: l.producto_id,
        cantidad: l.qty,
        opcion_ids: l.opcion_ids || [],
        observacion: l.obs || ''
      }
  );

  try {
    const creado = await api('/api/pedidos', {
      method: 'POST',
      body: JSON.stringify({ mesa_numero: mesaNumero, lineas: lineasPayload })
    });
    await api(`/api/pedidos/${creado.id}/confirmar`, { method: 'POST' });
    draft = null;
    mesaManual = false;
    renderMenu();
    await Promise.all([cargarPedidosAPI(), cargarMesas()]);
    go('orders');
  } catch (err) {
    alert(err.message);
  }
}

async function cargarComandas(opts = {}) {
  const u = getUsuarioActual();
  if (!u || !['ADMINISTRADOR', 'ENCARGADO_AREA', 'PATINADOR'].includes(u.rol)) return;
  const qs = kdsEstadoFiltro ? `?estado=${encodeURIComponent(kdsEstadoFiltro)}` : '';
  const url = `/api/comandas${qs}`;
  try {
    const datos = await pedirRecurso('comandas', url, opts);
    if (datos === undefined || !hayCambios('comandas', url, datos, opts)) return;
    COMANDAS_API = datos;
    renderComandas();
  } catch (e) {
    if (opts.silencioso) {
      console.warn('No se pudieron actualizar las comandas:', e.message);
      return;
    }
    $('#kdsList').innerHTML = `<div class="empty" style="color:var(--bad)">Error: ${esc(e.message)}</div>`;
  }
}

function renderComandas() {
  const u = getUsuarioActual();
  if (!COMANDAS_API.length) {
    $('#kdsList').innerHTML = '<div class="empty">No hay comandas en este estado.</div>';
    return;
  }

  $('#kdsList').innerHTML = COMANDAS_API.map(c => {
    let accionHtml = '';
    if (['ENCARGADO_AREA', 'ADMINISTRADOR'].includes(u?.rol)) {
      if (c.estado === 'PENDIENTE') {
        accionHtml = `<button class="btn sm" data-kds-estado="${c.id}" data-next="EN_PREPARACION">Iniciar preparación</button>`;
      } else if (c.estado === 'EN_PREPARACION') {
        accionHtml = `<button class="btn ok sm" data-kds-estado="${c.id}" data-next="LISTO">Marcar LISTO</button>`;
      }
    }
    if (['PATINADOR', 'ADMINISTRADOR'].includes(u?.rol) && c.estado === 'LISTO') {
      accionHtml += `<button class="btn ok sm" data-kds-entregar="${c.id}">Entregar a mesa</button>`;
    }
    if (['ENCARGADO_AREA', 'ADMINISTRADOR'].includes(u?.rol) && c.estado !== 'CANCELADA') {
      accionHtml += `
        <button class="btn ghost sm" data-kds-imprimir="${c.id}">Reimprimir</button>
        <button class="btn ghost sm" data-kds-ticket="${c.id}">Ticket</button>
      `;
    }

    return `
      <div class="order">
        <div class="row">
          <b>${etiquetaCuenta(c.mesa_numero, c.cuenta_id, c.pedido_id, c.numero_area)}</b>
          <span class="tag">${AREAS_LABEL[c.area] || c.area}</span>
        </div>
        <div class="row">
          ${c.estado === 'CANCELADA'
            ? '<span class="tag" style="background:#f6d0d0;color:var(--bad)">CANCELADA</span>'
            : `<span class="tag w">${c.estado}</span>`}
          <small style="color:var(--mut)">${new Date(c.recibida_en + 'Z').toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}</small>
        </div>
        <div style="font-size:13px;display:grid;gap:4px;margin-top:4px">
          ${(c.lineas || []).map(l => {
            const anulada = l.activa === false;
            return `
            <div>
              <b style="${anulada ? 'text-decoration:line-through;opacity:.6' : ''}">${l.cantidad}x ${esc(l.nombre)}</b>
              ${anulada ? `<small style="color:var(--bad);display:block"><b>CANCELADO</b>${l.motivo_cancelacion ? ` · ${esc(l.motivo_cancelacion)}` : ''}</small>` : ''}
              ${l.opciones?.length ? `<small style="color:var(--mut);display:block;${anulada ? 'text-decoration:line-through' : ''}">Opción: ${esc(l.opciones.join(', '))}</small>` : ''}
              ${l.observacion ? `<small style="color:var(--warn);display:block;${anulada ? 'text-decoration:line-through' : ''}">Obs: ${esc(l.observacion)}</small>` : ''}
            </div>
          `;
          }).join('')}
        </div>
        ${accionHtml ? `<div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">${accionHtml}</div>` : ''}
      </div>
    `;
  }).join('');
}

$('#kdsEstadoChips').onclick = e => {
  const b = e.target.closest('[data-kds-estado]');
  if (!b) return;
  kdsEstadoFiltro = b.dataset.kdsEstado;
  $$('#kdsEstadoChips .chip').forEach(x => x.classList.toggle('on', x === b));
  cargarComandas();
};

$('#btnRefreshKds').onclick = () => cargarComandas({ forzar: true });
$('#btnOpenKds').onclick = () => { cargarComandas(); go('kds'); };

$('#kdsList').onclick = async e => {
  const btnImp = e.target.closest('[data-kds-imprimir]');
if (btnImp) {
  const id = +btnImp.dataset.kdsImprimir;
  try {
    const res = await api(`/api/comandas/${id}/imprimir`, { method: 'POST' });
    const cm = COMANDAS_API.find(x => x.id === id);
    alert(`${cm ? etiquetaCuenta(cm.mesa_numero, cm.cuenta_id, cm.pedido_id, cm.numero_area) : `Comanda ${id}`} enviada a impresión${res.archivo_impresion ? ` (${res.archivo_impresion})` : ''}.`);
    await cargarComandas();
  } catch (err) {
    alert(err.message);
  }
  return;
}

const btnTkt = e.target.closest('[data-kds-ticket]');
if (btnTkt) {
  const id = +btnTkt.dataset.kdsTicket;
  try {
    const resp = await fetch(`/api/comandas/${id}/ticket`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData.detail || 'Ticket no disponible');
    }
    const texto = await resp.text();
    const blob = new Blob([texto], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const cmt = COMANDAS_API.find(x => x.id === id);
    a.download = cmt ? `comanda-${cmt.area}-${String(cmt.numero_area).padStart(3, '0')}.txt` : `comanda-${id}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (err) {
    alert(err.message);
  }
}
  const btnEst = e.target.closest('[data-kds-estado]');
  if (btnEst) {
    try {
      await api(`/api/comandas/${+btnEst.dataset.kdsEstado}/estado`, {
        method: 'PUT',
        body: JSON.stringify({ estado: btnEst.dataset.next })
      });
      await cargarComandas();
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  const btnEnt = e.target.closest('[data-kds-entregar]');
  if (btnEnt) {
    try {
      await api(`/api/comandas/${+btnEnt.dataset.kdsEntregar}/entregar`, { method: 'POST' });
      await cargarComandas();
    } catch (err) {
      alert(err.message);
    }
  }
};

/* ---------- Inicialización ---------- */
/* ---------- Login, rol y arranque ---------- */
async function iniciarSesionApp() {
  const nav = $('nav');
  if (nav) nav.style.display = '';
  aplicarPermisosRol();
  renderChipsKds();
  const u = getUsuarioActual();
  const vistaInicio = ROL_PERMISOS[u?.rol]?.inicio || 'orders';

  await cargarMesas();
  if (vistaInicio === 'orders') await cargarPedidosAPI();
  if (vistaInicio === 'kds') await cargarComandas();
  if (vistaInicio === 'sales') await cargarCuentas();
  if (u?.rol === 'ADMINISTRADOR' || u?.rol === 'MESERO') {
    await cargarMenu();
  }
  conectarSSE();
  iniciarRefresco();
  go(vistaInicio);
}

const loginForm = $('#loginForm');
if (loginForm) {
  loginForm.onsubmit = async e => {
    e.preventDefault();
    const usuario = $('#loginUser').value.trim();
    const contrasena = $('#loginPass').value;
    const err = $('#loginErr');
    if (err) err.style.display = 'none';

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario, contrasena })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Credenciales inválidas');
      }

      localStorage.setItem('pdv_token', data.access_token);

      let perfil = data.usuario || null;
      if (!perfil) {
        const meRes = await fetch('/api/auth/me', {
          headers: { 'Authorization': `Bearer ${data.access_token}` }
        });
        if (meRes.ok) perfil = await meRes.json();
      }
      if (perfil) {
        localStorage.setItem('pdv_usuario', JSON.stringify(perfil));
      }

      $('#loginPass').value = '';
      await iniciarSesionApp();
    } catch (ex) {
      if (err) {
        err.textContent = ex.message;
        err.style.display = 'block';
      }
    }
  };
}

const btnLogout = $('#btnLogout');
if (btnLogout) {
  btnLogout.onclick = () => {
    mostrarLogin();
  };
}

(async function initAuth() {
  const token = localStorage.getItem('pdv_token');
  if (!token) {
    mostrarLogin();
    return;
  }
  try {
    if (!getUsuarioActual()) {
      const meRes = await fetch('/api/auth/me', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!meRes.ok) throw new Error('Token inválido');
      localStorage.setItem('pdv_usuario', JSON.stringify(await meRes.json()));
    }
    await iniciarSesionApp();
  } catch {
    mostrarLogin();
  }
})();

