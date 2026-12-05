import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { parseCSV, parseMonto, parseFecha, hashTexto, categoriaPorReglas, aCSV } from './csv.js';
import { lineas, barras, dona, area, dineroCorto } from './charts.js';
import {
  rendimientoCuenta, proyectarSaldo, mesesParaMeta, aporteNecesario,
  simularMSI, simularCredito, sumarMeses, mesesHasta,
} from './finanzas.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const fmtFecha = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtMes = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fmtHoy = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

const TITULOS = { inicio: 'Inicio', movs: 'Movimientos', metas: 'Metas', cuentas: 'Cuentas', ajustes: 'Ajustes' };
const TIPOS_CUENTA = { debito: 'Débito', credito: 'Crédito', efectivo: 'Efectivo', ahorro: 'Ahorro', inversion: 'Inversión' };
const GRUPOS_CUENTA = [
  { titulo: 'Disponible', tipos: ['debito', 'efectivo'] },
  { titulo: 'Ahorro e inversión', tipos: ['ahorro', 'inversion'] },
  { titulo: 'Tarjetas de crédito', tipos: ['credito'] },
];
// Paleta categorica validada (orden fijo; el color sigue a la categoria, no a su ranking)
const CATEGORICA = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const GRIS_OTROS = '#8fa59c';
const SERIES = { ingresos: '#00a888', gastos: '#eb6263', actual: '#338ced', anterior: '#a9bdb5', ahorro: '#00a888' };
const fmtMesCorto = new Intl.DateTimeFormat('es-MX', { month: 'short', timeZone: 'UTC' });
const fmtMesAnio = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const mesLargo = (ym) => fmtMesAnio.format(new Date(ym + '-15T00:00:00Z'));
const PLANTILLAS = {
  turbo: { nombre: 'Cajita Turbo', tipo: 'ahorro', tasa: 13, tope: 25000 },
  nu247: { nombre: 'Cajita Nu 24/7', tipo: 'ahorro', tasa: 6.25, tope: null },
  congelada: { nombre: 'Cajita congelada 180 días', tipo: 'ahorro', tasa: 6.55, tope: null },
  nudebito: { nombre: 'Nu', tipo: 'debito', tasa: 0, tope: null },
};
const ICONOS = {
  gasto: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  ingreso: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  transferencia: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
};
const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const esAhorro = (tipo) => tipo === 'ahorro' || tipo === 'inversion';

const estado = {
  usuarioId: undefined,   // undefined = aun no sabemos; null = sin sesion
  mes: hoyISO().slice(0, 7),
  vista: 'inicio',
  ajustes: null,
  cuentas: [],
  categorias: [],
  reglas: [],
  saldos: [],
  movs: [],
  historial: [],      // ultimos 6 meses hasta el mes elegido
  metas: [],
  aportesMeta: [],    // transferencias ligadas a metas (todo el historial)
  filtroTipo: '',
  busqueda: '',
  ultimaCuenta: null,
  csv: null,
  importables: [],
};

// ================================================================ utilidades
function toast(msg, error = false) {
  const t = $('#toast');
  // La hoja abierta vive en la capa superior: el aviso debe ir dentro para verse
  const contenedor = $('#hoja').open ? $('#hoja') : document.body;
  if (t.parentElement !== contenedor) contenedor.appendChild(t);
  t.textContent = msg;
  t.className = error ? 'visible error' : 'visible';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = ''), error ? 5000 : 2500);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function hoyISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

const capitalizar = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function rangoMes(ym) {
  const [y, m] = ym.split('-').map(Number);
  const fin = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return [`${ym}-01`, fin];
}

async function q(consulta) {
  const { data, error } = await consulta;
  if (error) {
    toast(traducirError(error), true);
    throw error;
  }
  return data;
}

function traducirError(e) {
  const m = e.message || String(e);
  if (e.code === '23503') return 'No se puede borrar: tiene movimientos asociados. Mejor archívala.';
  if (e.code === '23505') return 'Ya existe un registro con ese nombre.';
  if (/Invalid login/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/Email not confirmed/i.test(m)) return 'Confirma tu correo antes de entrar.';
  if (/rate limit/i.test(m)) return 'Supabase limita los correos de confirmación por hora. Revisa tu bandeja (y spam) o espera e intenta más tarde.';
  if (/already registered/i.test(m)) return 'Ese correo ya tiene cuenta. Usa Entrar.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión. Intenta de nuevo.';
  return m;
}

const cuentaPorId = (id) => estado.cuentas.find((c) => c.id === id);
const categoriaPorId = (id) => estado.categorias.find((c) => c.id === id);
const nombreCuenta = (id) => cuentaPorId(id)?.nombre ?? '?';
const nombreCategoria = (id) => categoriaPorId(id)?.nombre ?? 'Sin categoría';

function opciones(lista, { vacia = null, texto = (x) => x.nombre } = {}) {
  const base = vacia !== null ? `<option value="">${esc(vacia)}</option>` : '';
  return base + lista.map((x) => `<option value="${esc(x.id)}">${esc(texto(x))}</option>`).join('');
}

// ================================================================ montos ocultos
function aplicarOcultos(ocultar) {
  document.body.classList.toggle('montos-ocultos', ocultar);
  $('#btn-ocultar').setAttribute('aria-pressed', String(ocultar));
  $('#btn-ocultar').setAttribute('aria-label', ocultar ? 'Mostrar montos' : 'Ocultar montos');
}
try { aplicarOcultos(localStorage.getItem('montosOcultos') === '1'); } catch { /* sin almacenamiento */ }
$('#btn-ocultar').addEventListener('click', () => {
  const ocultar = !document.body.classList.contains('montos-ocultos');
  aplicarOcultos(ocultar);
  try { localStorage.setItem('montosOcultos', ocultar ? '1' : '0'); } catch { /* sin almacenamiento */ }
});

// ================================================================ autenticacion
sb.auth.onAuthStateChange((_evento, session) => {
  const id = session?.user?.id ?? null;
  if (id === estado.usuarioId) return;   // ignora refrescos de token
  estado.usuarioId = id;
  $('#cargando')?.remove();
  $('#auth').hidden = !!id;
  $('#app').hidden = !id;
  if (id) setTimeout(cargarTodo, 0);   // no llamar a Supabase dentro del callback
});

$('#f-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
  if (error) toast(traducirError(error), true);
});

$('#btn-registro').addEventListener('click', async () => {
  const f = $('#f-login');
  if (!f.reportValidity()) return;
  const { data, error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.password.value });
  if (error) return toast(traducirError(error), true);
  if (!data.session) toast('Cuenta creada. Revisa tu correo para confirmarla.');
});

$('#btn-salir').addEventListener('click', () => sb.auth.signOut());

// ================================================================ carga
async function cargarTodo() {
  try {
    await cargarCatalogos();
    await recargarTrasCambio();
  } catch (e) {
    console.error(e);
  }
}

async function cargarCatalogos() {
  const [cuentas, categorias, reglas, ajustes, metas] = await Promise.all([
    q(sb.from('cuentas').select('*').order('nombre')),
    q(sb.from('categorias').select('*').order('nombre')),
    q(sb.from('reglas_categoria').select('*').order('patron')),
    q(sb.from('ajustes').select('*').maybeSingle()),
    q(sb.from('metas').select('*').order('creado_en')),
  ]);
  Object.assign(estado, { cuentas, categorias, reglas, metas, ajustes: ajustes ?? { nombre: null, meta_ahorro_mensual: 0 } });
  asignarColores();
  llenarSelects();
  renderAjustes();
  renderSaludo();
}

async function cargarMes() {
  // Un solo viaje: 6 meses hasta el mes elegido (para graficas) y de ahi se filtra el mes
  const [ini] = rangoMes(sumarMeses(estado.mes, -5));
  const [iniMes, fin] = rangoMes(estado.mes);
  const todos = [];
  for (let desde = 0; ; desde += 1000) {
    const lote = await q(
      sb.from('movimientos').select('*')
        .gte('fecha', ini).lt('fecha', fin)
        .order('fecha', { ascending: false })
        .order('creado_en', { ascending: false })
        .range(desde, desde + 999)
    );
    todos.push(...lote);
    if (lote.length < 1000) break;
  }
  estado.historial = todos;
  estado.movs = todos.filter((m) => m.fecha >= iniMes);
}

async function cargarSaldos() {
  const [saldos, aportes] = await Promise.all([
    q(sb.from('v_saldos').select('*').order('nombre')),
    q(sb.from('movimientos').select('meta_id,monto,cuenta_id,cuenta_destino_id,fecha').not('meta_id', 'is', null)),
  ]);
  estado.saldos = saldos;
  estado.aportesMeta = aportes;
}

function renderTodo() {
  renderInicio();
  renderMovs();
  renderDisponible();
  renderCuentas();
  renderRendimiento();
  renderMetas();
}

async function recargarTrasCambio() {
  await Promise.all([cargarMes(), cargarSaldos()]);
  renderTodo();
}

// ================================================================ navegacion
function irA(vista) {
  estado.vista = vista;
  $$('.vista').forEach((v) => (v.hidden = v.id !== `v-${vista}`));
  $$('.nav button').forEach((b) => b.classList.toggle('activo', b.dataset.vista === vista));
  const conMes = vista === 'inicio' || vista === 'movs';
  $('.selector-mes').hidden = !conMes;
  $('#titulo-vista').hidden = conMes;
  $('#titulo-vista').textContent = TITULOS[vista];
  $('#acciones-rapidas').hidden = !conMes;
  document.body.classList.toggle('con-acciones', conMes);
  window.scrollTo(0, 0);
}

$$('.nav button').forEach((b) => b.addEventListener('click', () => irA(b.dataset.vista)));
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ir]');
  if (b) irA(b.dataset.ir);
});

function pintarMes() {
  const [y, m] = estado.mes.split('-').map(Number);
  $('#mes-texto').textContent = capitalizar(fmtMes.format(new Date(Date.UTC(y, m - 1, 1))));
  $('#mes-sig').disabled = estado.mes >= hoyISO().slice(0, 7);
}

function moverMes(delta) {
  let [y, m] = estado.mes.split('-').map(Number);
  m += delta;
  if (m < 1) { m = 12; y--; }
  if (m > 12) { m = 1; y++; }
  estado.mes = `${y}-${String(m).padStart(2, '0')}`;
  pintarMes();
  cargarMes().then(() => { renderInicio(); renderMovs(); }).catch(console.error);
}
$('#mes-ant').addEventListener('click', () => moverMes(-1));
$('#mes-sig').addEventListener('click', () => moverMes(1));
pintarMes();

// ================================================================ Inicio
function renderSaludo() {
  const h = new Date().getHours();
  const base = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  const nombre = estado.ajustes?.nombre?.trim();
  $('#saludo').textContent = nombre ? `${base}, ${nombre}` : base;
  $('#fecha-hoy').textContent = capitalizar(fmtHoy.format(new Date()));
  const frases = [
    'Pequeño y constante le gana a grande y ocasional.',
    'Lo que se registra, se puede mejorar.',
    'Ahorrar es pagarte primero a ti.',
    'Cada gasto anotado es una decisión consciente.',
    'El interés compuesto premia la paciencia.',
  ];
  const dia = Math.floor(Date.now() / 86400000);
  $('#frase').textContent = `“${frases[dia % frases.length]}”`;
}

function calcularMes() {
  const r = { ingresos: 0, gastos: 0, fijos: 0, variables: 0, apartado: 0, porCat: new Map() };
  for (const m of estado.movs) {
    const v = Number(m.monto);
    if (m.tipo === 'ingreso') r.ingresos += v;
    else if (m.tipo === 'gasto') {
      r.gastos += v;
      const cat = categoriaPorId(m.categoria_id);
      if (cat?.fija) r.fijos += v; else r.variables += v;
      const k = cat?.nombre ?? 'Sin categoría';
      r.porCat.set(k, (r.porCat.get(k) || 0) + v);
    } else {
      // Apartado = transferencias de cuentas liquidas a ahorro/inversion, menos retiros de ahi
      const o = cuentaPorId(m.cuenta_id)?.tipo;
      const d = cuentaPorId(m.cuenta_destino_id)?.tipo;
      if (esAhorro(d) && !esAhorro(o)) r.apartado += v;
      if (esAhorro(o) && !esAhorro(d)) r.apartado -= v;
    }
  }
  r.balance = r.ingresos - r.gastos;
  return r;
}

function renderInicio() {
  const r = calcularMes();

  const bal = $('#balance-mes');
  bal.textContent = (r.balance > 0 ? '+' : '') + fmt.format(r.balance);
  bal.className = 'dinero ' + (r.balance < 0 ? 'negativo' : r.balance > 0 ? 'positivo' : '');
  $('#tasa-ahorro').textContent = r.ingresos > 0 ? `${Math.round((r.balance / r.ingresos) * 100)}%` : 'Sin ingresos';

  // Meta de ahorro
  const meta = Number(estado.ajustes?.meta_ahorro_mensual || 0);
  $('#ahorro-mes').textContent = fmt.format(r.apartado);
  const barra = $('#progreso-meta');
  if (meta > 0) {
    const pct = Math.max(0, Math.min(1, r.apartado / meta));
    $('#de-meta').textContent = ` de ${fmt.format(meta)}`;
    barra.style.width = `${pct * 100}%`;
    $('#barra-meta').setAttribute('aria-valuenow', String(Math.round(pct * 100)));
    $('#texto-meta').textContent = r.apartado >= meta
      ? 'Meta cumplida este mes.'
      : `Te faltan ${fmt.format(meta - r.apartado)} por apartar.`;
  } else {
    $('#de-meta').textContent = '';
    barra.style.width = '0';
    $('#texto-meta').innerHTML = 'Aún no tienes meta. <button class="enlace" data-ir="ajustes">Definir meta</button>';
  }

  $('#r-ingresos').textContent = fmt.format(r.ingresos);
  $('#r-gastos').textContent = fmt.format(r.gastos);
  $('#r-fijos').textContent = fmt.format(r.fijos);
  $('#r-variables').textContent = fmt.format(r.variables);
  $('#r-ahorro').textContent = fmt.format(r.apartado);

  // Proyeccion: fijos tal cual + variables al ritmo diario actual (solo mes en curso)
  const hoy = hoyISO();
  const p = $('#proyeccion');
  if (estado.mes === hoy.slice(0, 7) && r.gastos > 0) {
    const [y, mo, d] = hoy.split('-').map(Number);
    const diasMes = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const proy = r.fijos + (r.variables / d) * diasMes;
    p.innerHTML = `Proyección de gasto al cierre: <b class="dinero">${fmt.format(proy)}</b>` +
      (d < 7 ? ' <span class="aviso">(pocos días de datos, tómala con cautela)</span>' : '');
    $('#chip-proyeccion').textContent = dineroCorto(proy);
  } else {
    p.textContent = '';
    $('#chip-proyeccion').textContent = r.gastos ? 'Mes cerrado' : '-';
  }

  renderGraficas(r);
  renderMetasInicio();

  $('#ultimos').innerHTML = estado.movs.length
    ? estado.movs.slice(0, 5).map(itemMov).join('')
    : '<li class="vacio">Aún no hay movimientos. Usa los botones de abajo para registrar el primero.</li>';
}

function renderDisponible() {
  const activas = estado.saldos.filter((s) => s.activa);
  const suma = (tipos) => activas.filter((s) => tipos.includes(s.tipo)).reduce((a, s) => a + Number(s.saldo), 0);
  const liquido = suma(['debito', 'efectivo']);
  const deuda = suma(['credito']);
  const disponible = liquido + deuda;
  const el = $('#disponible');
  el.textContent = fmt.format(disponible);
  el.classList.toggle('negativo', disponible < 0);
  $('#desglose-disponible').innerHTML = deuda
    ? `Débito y efectivo <span class="dinero">${fmt.format(liquido)}</span> menos tarjetas <span class="dinero">${fmt.format(Math.abs(deuda))}</span>`
    : 'Débito y efectivo';
  const rinde = activas.reduce((a, s) => a + (Number(s.tasa_anual) > 0 && s.saldo > 0
    ? rendimientoCuenta(Number(s.saldo), Number(s.tasa_anual), s.tope_rendimiento ? Number(s.tope_rendimiento) : null).mes : 0), 0);
  $('#rinde-mes').textContent = rinde ? `+${fmt.format(rinde)}` : '$0';
  $('#rinde-mes').className = 'dinero' + (rinde ? ' positivo' : '');
}

// ================================================================ Movimientos
function itemMov(m) {
  const transf = m.tipo === 'transferencia';
  const titulo = m.descripcion || (transf ? 'Transferencia' : nombreCategoria(m.categoria_id));
  const detalle = transf
    ? `${esc(nombreCuenta(m.cuenta_id))} a ${esc(nombreCuenta(m.cuenta_destino_id))}`
    : m.descripcion
      ? `${esc(nombreCategoria(m.categoria_id))} · ${esc(nombreCuenta(m.cuenta_id))}`
      : esc(nombreCuenta(m.cuenta_id));
  const signo = m.tipo === 'gasto' ? '-' : m.tipo === 'ingreso' ? '+' : '';
  return `
    <li class="mov" data-id="${m.id}" tabindex="0">
      <span class="icono-mov ${m.tipo}">${svg(ICONOS[m.tipo])}</span>
      <span class="mov-texto"><b>${esc(titulo)}</b><small>${detalle}</small></span>
      <strong class="dinero ${m.tipo}">${signo}${fmt.format(m.monto)}</strong>
    </li>`;
}

function renderMovs() {
  const t = estado.busqueda.trim().toLowerCase();
  const lista = estado.movs.filter((m) => {
    if (estado.filtroTipo && m.tipo !== estado.filtroTipo) return false;
    if (!t) return true;
    const texto = `${m.descripcion ?? ''} ${nombreCategoria(m.categoria_id)} ${nombreCuenta(m.cuenta_id)}`.toLowerCase();
    return texto.includes(t);
  });
  const ul = $('#lista-movs');
  const totalTxt = $('#total-filtro');
  if (!lista.length) {
    ul.innerHTML = `<li class="vacio">${estado.movs.length ? 'Nada coincide con el filtro.' : 'No hay movimientos este mes.'}</li>`;
    totalTxt.textContent = '';
    return;
  }
  const neto = lista.reduce((a, m) => a + (m.tipo === 'ingreso' ? +m.monto : m.tipo === 'gasto' ? -m.monto : 0), 0);
  totalTxt.innerHTML = `${lista.length} movimientos · neto <span class="dinero">${fmt.format(neto)}</span>`;
  let html = '';
  let fecha = '';
  for (const m of lista) {
    if (m.fecha !== fecha) {
      fecha = m.fecha;
      html += `<li class="separador">${esc(capitalizar(fmtFecha.format(new Date(m.fecha + 'T00:00:00Z'))))}</li>`;
    }
    html += itemMov(m);
  }
  ul.innerHTML = html;
}

$('#buscar').addEventListener('input', (e) => { estado.busqueda = e.target.value; renderMovs(); });
$('#filtro-tipo').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  estado.filtroTipo = b.dataset.tipo;
  $$('#filtro-tipo button').forEach((x) => x.classList.toggle('activo', x === b));
  renderMovs();
});

function abrirDesdeLista(e) {
  const li = e.target.closest('.mov');
  if (!li) return;
  const m = estado.movs.find((x) => x.id === li.dataset.id);
  if (m) abrirHoja(m.tipo, m);
}
for (const id of ['#lista-movs', '#ultimos']) {
  $(id).addEventListener('click', abrirDesdeLista);
  $(id).addEventListener('keydown', (e) => e.key === 'Enter' && abrirDesdeLista(e));
}

// ================================================================ Hoja de movimiento
const hoja = $('#hoja');
const fMov = $('#f-mov');
const tipoSel = () => fMov.querySelector('input[name="tipo"]:checked').value;

function actualizarCamposTipo() {
  const tipo = tipoSel();
  const transf = tipo === 'transferencia';
  $('#campo-destino').hidden = !transf;
  $('#campo-categoria').hidden = transf;
  $('#lbl-cuenta').textContent = transf ? 'Desde' : 'Cuenta';
  $('#campo-meta').hidden = !transf || !estado.metas.some((m) => !m.completada);
  hoja.dataset.tipo = tipo;
  if (!transf) {
    const actual = fMov.categoria.value;
    fMov.categoria.innerHTML = opciones(estado.categorias.filter((c) => c.tipo === tipo), { vacia: 'Sin categoría' });
    if ([...fMov.categoria.options].some((o) => o.value === actual)) fMov.categoria.value = actual;
  }
}
fMov.querySelectorAll('input[name="tipo"]').forEach((r) => r.addEventListener('change', actualizarCamposTipo));

function abrirHoja(tipo, mov = null, { destinoTipos = null, metaId = null } = {}) {
  if (!estado.cuentas.some((c) => c.activa)) {
    toast('Primero crea una cuenta.', true);
    return irA('cuentas');
  }
  fMov.reset();
  fMov.querySelector(`input[name="tipo"][value="${tipo}"]`).checked = true;
  actualizarCamposTipo();
  fMov.elements.mov_id.value = mov?.id ?? '';
  fMov.meta.innerHTML = opciones(estado.metas.filter((m) => !m.completada || m.id === mov?.meta_id), { vacia: 'Ninguna' });
  fMov.meta.value = mov?.meta_id ?? metaId ?? '';
  fMov.fecha.value = mov?.fecha ?? hoyISO();
  if (mov) {
    fMov.monto.value = mov.monto;
    fMov.cuenta.value = mov.cuenta_id;
    if (mov.cuenta_destino_id) fMov.destino.value = mov.cuenta_destino_id;
    fMov.categoria.value = mov.categoria_id || '';
    fMov.descripcion.value = mov.descripcion || '';
  } else {
    const liquida = estado.cuentas.find((c) => c.activa && (c.tipo === 'debito' || c.tipo === 'efectivo'));
    if (estado.ultimaCuenta && cuentaPorId(estado.ultimaCuenta)?.activa) fMov.cuenta.value = estado.ultimaCuenta;
    else if (liquida) fMov.cuenta.value = liquida.id;
    if (destinoTipos) {
      const d = estado.cuentas.find((c) => c.activa && destinoTipos.includes(c.tipo));
      if (d) fMov.destino.value = d.id;
    }
    const meta = metaId && estado.metas.find((m) => m.id === metaId);
    if (meta?.cuenta_id && cuentaPorId(meta.cuenta_id)?.activa) fMov.destino.value = meta.cuenta_id;
    if (fMov.destino.value === fMov.cuenta.value) {
      const otra = estado.cuentas.find((c) => c.activa && c.id !== fMov.cuenta.value);
      if (otra) fMov.destino.value = otra.id;
    }
  }
  $('#hoja-titulo').textContent = mov ? 'Editar movimiento' : tipo === 'transferencia' ? 'Transferir o apartar' : `Nuevo ${tipo}`;
  $('#btn-guardar').textContent = mov ? 'Guardar cambios' : 'Guardar';
  $('#btn-borrar').hidden = !mov;
  hoja.showModal();
  if (!mov) setTimeout(() => fMov.monto.focus(), 50);
}

$$('[data-nuevo]').forEach((b) => b.addEventListener('click', () => abrirHoja(b.dataset.nuevo)));
$('#btn-ir-ajustes').addEventListener('click', () => irA('ajustes'));
$('#btn-apartar-hero').addEventListener('click', () => $('#btn-apartar').click());
$('#btn-apartar').addEventListener('click', () => {
  if (!estado.cuentas.some((c) => c.activa && esAhorro(c.tipo))) {
    toast('Crea una cuenta de tipo Ahorro o Inversión para apartar dinero.', true);
    return irA('cuentas');
  }
  abrirHoja('transferencia', null, { destinoTipos: ['ahorro', 'inversion'] });
});
$('#btn-cerrar-hoja').addEventListener('click', () => hoja.close());
hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });   // toque fuera de la hoja

fMov.addEventListener('submit', async (e) => {
  e.preventDefault();
  const tipo = tipoSel();
  const monto = parseMonto(fMov.monto.value);
  if (!(monto > 0)) return toast('Escribe un monto mayor a cero.', true);
  if (tipo === 'transferencia' && fMov.destino.value === fMov.cuenta.value) {
    return toast('La cuenta destino debe ser distinta.', true);
  }
  const fila = {
    user_id: estado.usuarioId,
    tipo,
    monto: Math.round(monto * 100) / 100,
    cuenta_id: fMov.cuenta.value,
    cuenta_destino_id: tipo === 'transferencia' ? fMov.destino.value : null,
    categoria_id: tipo === 'transferencia' ? null : fMov.categoria.value || null,
    meta_id: tipo === 'transferencia' ? fMov.meta.value || null : null,
    fecha: fMov.fecha.value,
    descripcion: fMov.descripcion.value.trim() || null,
  };
  const btn = $('#btn-guardar');
  btn.disabled = true;
  try {
    const id = fMov.elements.mov_id.value;
    if (id) await q(sb.from('movimientos').update(fila).eq('id', id));
    else await q(sb.from('movimientos').insert(fila));
    estado.ultimaCuenta = fila.cuenta_id;
    hoja.close();
    toast(id ? 'Movimiento actualizado' : 'Movimiento guardado');
    await recargarTrasCambio();
  } catch (err) {
    console.error(err);
  } finally {
    btn.disabled = false;
  }
});

$('#btn-borrar').addEventListener('click', async () => {
  const id = fMov.elements.mov_id.value;
  if (!id || !confirm('¿Borrar este movimiento?')) return;
  try {
    await q(sb.from('movimientos').delete().eq('id', id));
    hoja.close();
    toast('Movimiento borrado');
    await recargarTrasCambio();
  } catch (err) {
    console.error(err);
  }
});

// ================================================================ Cuentas
function renderCuentas() {
  const activas = estado.saldos.filter((s) => s.activa);
  const total = activas.reduce((a, s) => a + Number(s.saldo), 0);
  const pat = $('#patrimonio');
  pat.textContent = fmt.format(total);
  pat.classList.toggle('negativo', total < 0);

  const fila = (s) => `
    <li>
      <span class="mov-texto"><b>${esc(s.nombre)}</b><small>${TIPOS_CUENTA[s.tipo]}${Number(s.tasa_anual) > 0 ? ` · ${Number(s.tasa_anual)}% anual` : ''}</small></span>
      <span class="derecha">
        <strong class="dinero ${Number(s.saldo) < 0 ? 'negativo' : ''}">${fmt.format(s.saldo)}</strong>
        <span class="botones">
          <button class="mini" data-accion="tasa-cuenta" data-id="${s.id}">Tasa</button>
          <button class="mini" data-accion="archivar-cuenta" data-id="${s.id}">${s.activa ? 'Archivar' : 'Activar'}</button>
          <button class="mini peligro" data-accion="borrar-cuenta" data-id="${s.id}">Borrar</button>
        </span>
      </span>
    </li>`;

  let html = '';
  for (const g of GRUPOS_CUENTA) {
    const items = activas.filter((s) => g.tipos.includes(s.tipo));
    if (!items.length) continue;
    const sub = items.reduce((a, s) => a + Number(s.saldo), 0);
    html += `
      <article class="tarjeta sin-relleno grupo">
        <div class="tarjeta-titulo relleno"><h2>${g.titulo}</h2><span class="dinero subtotal">${fmt.format(sub)}</span></div>
        <ul class="lista">${items.map(fila).join('')}</ul>
      </article>`;
  }
  const archivadas = estado.saldos.filter((s) => !s.activa);
  if (archivadas.length) {
    html += `
      <details class="tarjeta sin-relleno grupo">
        <summary class="relleno">Archivadas (${archivadas.length})</summary>
        <ul class="lista">${archivadas.map(fila).join('')}</ul>
      </details>`;
  }
  $('#grupos-cuentas').innerHTML = html || '<p class="nota">Aún no tienes cuentas.</p>';
}

$('#plantilla-cuenta').addEventListener('change', (e) => {
  const p = PLANTILLAS[e.target.value];
  if (!p) return;
  const f = $('#f-cuenta');
  f.nombre.value = p.nombre;
  f.tipo.value = p.tipo;
  f.tasa.value = p.tasa || '';
  f.tope.value = p.tope ?? '';
});

$('#f-cuenta').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  let saldo = f.saldo.value.trim() ? parseMonto(f.saldo.value) : 0;
  if (Number.isNaN(saldo)) return toast('Saldo inválido.', true);
  if (f.tipo.value === 'credito') saldo = -Math.abs(saldo);   // la deuda se guarda en negativo
  const tasa = f.tasa.value.trim() ? parseMonto(f.tasa.value) : 0;
  const tope = f.tope.value.trim() ? parseMonto(f.tope.value) : null;
  if (Number.isNaN(tasa) || tasa < 0 || tasa > 100) return toast('Rendimiento inválido.', true);
  if (Number.isNaN(tope) || (tope !== null && tope <= 0)) return toast('Tope inválido.', true);
  try {
    await q(sb.from('cuentas').insert({
      user_id: estado.usuarioId, nombre: f.nombre.value.trim(), tipo: f.tipo.value, saldo_inicial: saldo,
      tasa_anual: tasa, tope_rendimiento: tope,
    }));
    f.reset();
    toast('Cuenta agregada');
    await cargarTodo();
  } catch (err) { console.error(err); }
});

// ================================================================ Ajustes
function llenarSelects() {
  const htmlCuentas = opciones(estado.cuentas.filter((c) => c.activa));
  for (const sel of [fMov.cuenta, fMov.destino, $('#imp-cuenta')]) {
    const actual = sel.value;
    sel.innerHTML = htmlCuentas;
    if (actual && [...sel.options].some((o) => o.value === actual)) sel.value = actual;
  }
  $('#f-regla').categoria.innerHTML = opciones(estado.categorias, { texto: (c) => `${c.nombre} (${c.tipo})` });
  $('#f-meta').cuenta.innerHTML = opciones(
    estado.cuentas.filter((c) => c.activa && (esAhorro(c.tipo) || Number(c.tasa_anual) > 0)),
    { vacia: 'Sin cuenta (sin rendimiento)', texto: (c) => `${c.nombre}${Number(c.tasa_anual) ? ` (${Number(c.tasa_anual)}%)` : ''}` }
  );
}

function renderAjustes() {
  const fp = $('#f-perfil');
  fp.nombre.value = estado.ajustes?.nombre ?? '';
  const meta = Number(estado.ajustes?.meta_ahorro_mensual || 0);
  fp.meta.value = meta ? meta.toFixed(2) : '';

  $('#lista-categorias').innerHTML = estado.categorias.map((c) => `
    <li>
      <span class="mov-texto"><b>${esc(c.nombre)}</b><small>${c.tipo === 'gasto' ? 'Gasto' : 'Ingreso'}</small></span>
      <span class="botones">
        ${c.tipo === 'gasto' ? `<label class="interruptor"><input type="checkbox" data-fija="${c.id}" ${c.fija ? 'checked' : ''}><span>Fijo</span></label>` : ''}
        <button class="mini peligro" data-accion="borrar-categoria" data-id="${c.id}">Borrar</button>
      </span>
    </li>`).join('');

  $('#lista-reglas').innerHTML = estado.reglas.length
    ? estado.reglas.map((r) => `
      <li><span class="mov-texto"><b>${esc(r.patron)}</b><small>${esc(nombreCategoria(r.categoria_id))}</small></span>
        <button class="mini peligro" data-accion="borrar-regla" data-id="${r.id}">Borrar</button></li>`).join('')
    : '<li class="vacio">Sin reglas todavía.</li>';
}

// Meta realista: comparala contra el ingreso promedio de los ultimos meses
$('#f-perfil').meta.addEventListener('input', revisarMeta);
async function revisarMeta() {
  const meta = parseMonto($('#f-perfil').meta.value) || 0;
  const nota = $('#nota-meta');
  if (!meta) { nota.textContent = ''; return; }
  if (revisarMeta.promedio === undefined) {
    const desde = new Date();
    desde.setMonth(desde.getMonth() - 3);
    const filas = await q(sb.from('movimientos').select('monto').eq('tipo', 'ingreso').gte('fecha', desde.toISOString().slice(0, 10)));
    revisarMeta.promedio = filas.reduce((a, f) => a + Number(f.monto), 0) / 3;
  }
  const prom = revisarMeta.promedio;
  nota.textContent = prom > 0
    ? `Equivale al ${Math.round((meta / prom) * 100)}% de tu ingreso promedio de los últimos 3 meses (${fmt.format(prom)}).` +
      (meta > prom * 0.5 ? ' Es más de la mitad: difícil de sostener.' : '')
    : 'Registra ingresos para comparar la meta contra lo que realmente ganas.';
}

$('#f-perfil').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const meta = f.meta.value.trim() ? parseMonto(f.meta.value) : 0;
  if (Number.isNaN(meta) || meta < 0) return toast('Meta inválida.', true);
  try {
    const data = await q(sb.from('ajustes').upsert({
      user_id: estado.usuarioId,
      nombre: f.nombre.value.trim() || null,
      meta_ahorro_mensual: meta,
      actualizado_en: new Date().toISOString(),
    }, { onConflict: 'user_id' }).select().single());
    estado.ajustes = data;
    renderSaludo();
    renderInicio();
    toast('Ajustes guardados');
  } catch (err) { console.error(err); }
});

$('#lista-categorias').addEventListener('change', async (e) => {
  const id = e.target.dataset.fija;
  if (!id) return;
  try {
    await q(sb.from('categorias').update({ fija: e.target.checked }).eq('id', id));
    categoriaPorId(id).fija = e.target.checked;
    renderInicio();
  } catch (err) {
    e.target.checked = !e.target.checked;
    console.error(err);
  }
});

$('main').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-accion]');
  if (!b) return;
  const { accion, id } = b.dataset;
  try {
    if (accion === 'tasa-cuenta') {
      const c = cuentaPorId(id);
      const t = prompt(`Rendimiento anual % de ${c.nombre} (0 si no rinde):`, String(Number(c.tasa_anual) || 0));
      if (t === null) return;
      const tasa = parseMonto(t) ?? 0;
      if (Number.isNaN(tasa) || tasa < 0 || tasa > 100) return toast('Rendimiento inválido.', true);
      const tp = prompt('Monto máximo que gana esa tasa (vacío = sin tope):', c.tope_rendimiento ?? '');
      if (tp === null) return;
      const tope = tp.trim() ? parseMonto(tp) : null;
      if (Number.isNaN(tope)) return toast('Tope inválido.', true);
      await q(sb.from('cuentas').update({ tasa_anual: tasa, tope_rendimiento: tope }).eq('id', id));
    } else if (accion === 'aportar-meta') {
      return abrirHoja('transferencia', null, { destinoTipos: ['ahorro', 'inversion'], metaId: id });
    } else if (accion === 'completar-meta') {
      const m = estado.metas.find((x) => x.id === id);
      await q(sb.from('metas').update({ completada: !m.completada }).eq('id', id));
    } else if (accion === 'borrar-meta') {
      if (!confirm('¿Borrar la meta? Los movimientos se conservan, solo pierden la etiqueta.')) return;
      await q(sb.from('metas').delete().eq('id', id));
    } else if (accion === 'meta-desde-sim') {
      return crearMetaDesdeSimulacion();
    } else if (accion === 'archivar-cuenta') {
      const c = cuentaPorId(id);
      await q(sb.from('cuentas').update({ activa: !c.activa }).eq('id', id));
    } else if (accion === 'borrar-cuenta') {
      if (!confirm('¿Borrar la cuenta? Solo funciona si no tiene movimientos.')) return;
      await q(sb.from('cuentas').delete().eq('id', id));
    } else if (accion === 'borrar-categoria') {
      if (!confirm('¿Borrar la categoría? Sus movimientos quedarán sin categoría.')) return;
      await q(sb.from('categorias').delete().eq('id', id));
    } else if (accion === 'borrar-regla') {
      await q(sb.from('reglas_categoria').delete().eq('id', id));
    }
    await cargarTodo();
  } catch (err) {
    console.error(err);
  }
});

$('#f-categoria').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await q(sb.from('categorias').insert({ user_id: estado.usuarioId, nombre: f.nombre.value.trim(), tipo: f.tipo.value }));
    f.reset();
    toast('Categoría agregada');
    await cargarCatalogos();
  } catch (err) { console.error(err); }
});

$('#f-regla').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await q(sb.from('reglas_categoria').insert({ user_id: estado.usuarioId, patron: f.patron.value.trim(), categoria_id: f.categoria.value }));
    f.patron.value = '';
    toast('Regla agregada');
    await cargarCatalogos();
  } catch (err) { console.error(err); }
});

// ================================================================ Importar CSV
async function leerArchivo(file) {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8;
}

$('#imp-archivo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  $('#imp-resultado').innerHTML = '';
  $('#imp-importar').hidden = true;
  if (!file) return;
  const filas = parseCSV(await leerArchivo(file));
  if (!filas.length) return toast('El archivo está vacío.', true);
  estado.csv = { filas };
  const n = Math.max(...filas.slice(0, 20).map((f) => f.length));
  const cols = Array.from({ length: n }, (_, i) => ({ id: String(i), nombre: `${i + 1}: ${filas[0][i] ?? ''}` }));
  const html = opciones(cols);
  for (const id of ['#imp-col-fecha', '#imp-col-desc', '#imp-col-monto', '#imp-col-cargo', '#imp-col-abono']) $(id).innerHTML = html;
  const adivina = (re) => filas[0].findIndex((h) => re.test(h.toLowerCase()));
  const set = (sel, i) => i >= 0 && ($(sel).value = String(i));
  set('#imp-col-fecha', adivina(/fecha|date/));
  set('#imp-col-desc', adivina(/desc|concepto|detalle|referencia/));
  set('#imp-col-monto', adivina(/monto|importe|amount|cantidad/));
  set('#imp-col-cargo', adivina(/cargo|retiro|d[eé]bito/));
  set('#imp-col-abono', adivina(/abono|dep[oó]sito|cr[eé]dito/));
  if (adivina(/cargo|retiro/) >= 0 && adivina(/abono|dep[oó]sito/) >= 0) $('#imp-modo').value = 'dos';
  actualizarModo();
  $('#imp-mapeo').hidden = false;
});

function actualizarModo() {
  const dos = $('#imp-modo').value === 'dos';
  $('#campo-col-monto').hidden = dos;
  $('#campo-invertir').hidden = dos;
  $('#campo-col-cargo').hidden = !dos;
  $('#campo-col-abono').hidden = !dos;
}
$('#imp-modo').addEventListener('change', actualizarModo);

async function construirImportables() {
  const cuentaId = $('#imp-cuenta').value;
  const conEncabezado = $('#imp-encabezado').checked;
  const filas = conEncabezado ? estado.csv.filas.slice(1) : estado.csv.filas;
  const col = (id) => Number($(id).value);
  const [cF, cD, cM, cC, cA] = ['#imp-col-fecha', '#imp-col-desc', '#imp-col-monto', '#imp-col-cargo', '#imp-col-abono'].map(col);
  const dos = $('#imp-modo').value === 'dos';
  const invertir = $('#imp-invertir').checked;
  const catPorId = new Map(estado.categorias.map((c) => [c.id, c]));
  const ocurrencias = new Map();
  const ok = [];
  const errores = [];

  for (let i = 0; i < filas.length; i++) {
    const r = filas[i];
    const fecha = parseFecha(r[cF]);
    const desc = (r[cD] ?? '').trim().replace(/\s+/g, ' ');
    let v;
    if (dos) {
      v = Math.abs(parseMonto(r[cA]) ?? 0) - Math.abs(parseMonto(r[cC]) ?? 0);
    } else {
      v = parseMonto(r[cM]);
      if (invertir && v !== null) v = -v;
    }
    if (!fecha || v === null || Number.isNaN(v) || v === 0) {
      errores.push(i + 1 + (conEncabezado ? 1 : 0));
      continue;
    }
    const tipo = v < 0 ? 'gasto' : 'ingreso';
    const monto = Math.round(Math.abs(v) * 100) / 100;
    const base = `${cuentaId}|${fecha}|${monto}|${tipo}|${desc.toLowerCase()}`;
    const n = (ocurrencias.get(base) || 0) + 1;
    ocurrencias.set(base, n);
    ok.push({
      user_id: estado.usuarioId,
      cuenta_id: cuentaId,
      fecha,
      monto,
      tipo,
      descripcion: desc || null,
      categoria_id: categoriaPorReglas(desc, estado.reglas, tipo, catPorId),
      origen: 'csv',
      hash_import: await hashTexto(`${base}|${n}`),
    });
  }
  return { ok, errores };
}

$('#imp-previa').addEventListener('click', async () => {
  if (!estado.csv) return;
  if (!$('#imp-cuenta').value) return toast('Primero crea una cuenta.', true);
  const { ok, errores } = await construirImportables();
  estado.importables = ok;
  const sinCat = ok.filter((m) => !m.categoria_id).length;
  $('#imp-resultado').innerHTML = `
    <p class="nota">${ok.length} movimientos válidos · ${sinCat} sin categoría${errores.length ? ` · ${errores.length} filas ignoradas (${errores.slice(0, 10).join(', ')}${errores.length > 10 ? '…' : ''})` : ''}.</p>
    <ul class="lista compacta">${ok.slice(0, 6).map((m) => itemMov({ ...m, id: '' })).join('')}</ul>`;
  $('#imp-importar').hidden = ok.length === 0;
});

$('#imp-importar').addEventListener('click', async () => {
  const btn = $('#imp-importar');
  btn.disabled = true;
  let insertados = 0;
  try {
    for (let i = 0; i < estado.importables.length; i += 500) {
      const lote = estado.importables.slice(i, i + 500);
      const data = await q(
        sb.from('movimientos')
          .upsert(lote, { onConflict: 'user_id,hash_import', ignoreDuplicates: true })
          .select('id')
      );
      insertados += data.length;
    }
    const dup = estado.importables.length - insertados;
    toast(`${insertados} importados${dup ? `, ${dup} ya existían` : ''}.`);
    $('#imp-resultado').innerHTML = '';
    btn.hidden = true;
    $('#imp-archivo').value = '';
    $('#imp-mapeo').hidden = true;
    estado.csv = null;
    await recargarTrasCambio();
  } catch (err) {
    console.error(err);
  } finally {
    btn.disabled = false;
  }
});

// ================================================================ Exportar
$('#btn-exportar').addEventListener('click', async () => {
  try {
    const todos = [];
    for (let desde = 0; ; desde += 1000) {
      const lote = await q(sb.from('movimientos').select('*').order('fecha').order('creado_en').range(desde, desde + 999));
      todos.push(...lote);
      if (lote.length < 1000) break;
    }
    const filas = [['fecha', 'tipo', 'monto', 'cuenta', 'cuenta_destino', 'categoria', 'categoria_fija', 'descripcion', 'origen']];
    for (const m of todos) {
      const cat = categoriaPorId(m.categoria_id);
      filas.push([
        m.fecha, m.tipo, m.monto, nombreCuenta(m.cuenta_id),
        m.cuenta_destino_id ? nombreCuenta(m.cuenta_destino_id) : '',
        cat?.nombre ?? '', cat ? (cat.fija ? 'si' : 'no') : '',
        m.descripcion ?? '', m.origen,
      ]);
    }
    const blob = new Blob(['﻿' + aCSV(filas)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `movimientos_${hoyISO()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch (err) {
    console.error(err);
  }
});


// ================================================================ Graficas del inicio
const colorCategoria = new Map();
function asignarColores() {
  // Orden estable por fecha de creacion; "Otros gastos" y las que pasan de 8 van en gris
  colorCategoria.clear();
  const gastos = estado.categorias
    .filter((c) => c.tipo === 'gasto' && !/^otros/i.test(c.nombre))
    .sort((a, b) => String(a.creado_en).localeCompare(String(b.creado_en)));
  gastos.slice(0, CATEGORICA.length).forEach((c, i) => colorCategoria.set(c.id, CATEGORICA[i]));
}

function acumuladoDiario(movs, ym, hastaDia) {
  const [y, m] = ym.split('-').map(Number);
  const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const porDia = new Array(dias).fill(0);
  for (const x of movs) if (x.tipo === 'gasto' && x.fecha.startsWith(ym)) porDia[Number(x.fecha.slice(8, 10)) - 1] += Number(x.monto);
  let acc = 0;
  return porDia.map((v, i) => (hastaDia && i + 1 > hastaDia ? null : (acc += v)));
}

function renderGraficas(r) {
  const hoy = hoyISO();
  const esActual = estado.mes === hoy.slice(0, 7);
  const diaHoy = esActual ? Number(hoy.slice(8, 10)) : null;
  const anterior = sumarMeses(estado.mes, -1);
  const actual = acumuladoDiario(estado.historial, estado.mes, diaHoy);
  const previo = acumuladoDiario(estado.historial, anterior, null);
  const n = Math.max(actual.length, previo.length);
  while (actual.length < n) actual.push(null);
  while (previo.length < n) previo.push(null);
  const etiquetas = Array.from({ length: n }, (_, i) => `Día ${i + 1}`);
  lineas($('#g-acumulado'), {
    series: [
      { nombre: capitalizar(fmtMesCorto.format(new Date(estado.mes + '-15T00:00:00Z'))).replace('.', ''), color: SERIES.actual, valores: actual },
      { nombre: capitalizar(fmtMesCorto.format(new Date(anterior + '-15T00:00:00Z'))).replace('.', ''), color: SERIES.anterior, valores: previo, punteada: true },
    ],
    etiquetasX: etiquetas,
    marcasX: [0, 9, 19, n - 1],
    etiqueta: 'Gasto acumulado por día, este mes contra el anterior',
    formato: (v) => fmt.format(v),
  });
  // Comparativo al mismo dia
  const idx = (diaHoy ?? n) - 1;
  const a = actual[Math.min(idx, actual.length - 1)] ?? 0;
  const b = previo[Math.min(idx, previo.length - 1)] ?? 0;
  const comp = $('#comparativo');
  if (b > 0) {
    const pct = Math.round(((a - b) / b) * 100);
    comp.textContent = `${pct > 0 ? '+' : ''}${pct}% vs. mismo día del mes pasado`;
    comp.className = 'nota-titulo ' + (pct > 0 ? 'negativo' : 'positivo');
  } else {
    comp.textContent = '';
  }

  // Dona por categoria (con "Otros" en gris)
  const porId = new Map();
  for (const m of estado.movs) {
    if (m.tipo !== 'gasto') continue;
    const k = colorCategoria.has(m.categoria_id) ? m.categoria_id : 'otros';
    porId.set(k, (porId.get(k) || 0) + Number(m.monto));
  }
  const datos = [...porId.entries()]
    .filter(([k]) => k !== 'otros')
    .sort((x, y) => y[1] - x[1])
    .map(([k, v]) => ({ nombre: nombreCategoria(k), valor: v, color: colorCategoria.get(k) }));
  if (porId.has('otros')) datos.push({ nombre: 'Otros', valor: porId.get('otros'), color: GRIS_OTROS });
  if (datos.length) {
    dona($('#g-categorias'), { datos, etiqueta: 'Gasto por categoría', formato: (v) => fmt.format(v) });
  } else {
    $('#g-categorias').innerHTML = '<p class="vacio">Sin gastos registrados este mes.</p>';
  }

  // Ingresos y gastos ultimos 6 meses
  const meses = Array.from({ length: 6 }, (_, i) => sumarMeses(estado.mes, i - 5));
  const sum = (ym, tipo) => estado.historial.filter((m) => m.tipo === tipo && m.fecha.startsWith(ym)).reduce((x, m) => x + Number(m.monto), 0);
  barras($('#g-seis-meses'), {
    grupos: meses.map((ym) => fmtMesCorto.format(new Date(ym + '-15T00:00:00Z')).replace('.', '')),
    series: [
      { nombre: 'Ingresos', color: SERIES.ingresos, valores: meses.map((ym) => sum(ym, 'ingreso')) },
      { nombre: 'Gastos', color: SERIES.gastos, valores: meses.map((ym) => sum(ym, 'gasto')) },
    ],
    etiqueta: 'Ingresos y gastos de los últimos 6 meses',
    formato: (v) => fmt.format(v),
  });
}

// ================================================================ Metas
function progresoMeta(meta) {
  let aportado = 0;
  for (const a of estado.aportesMeta) {
    if (a.meta_id !== meta.id) continue;
    const o = cuentaPorId(a.cuenta_id)?.tipo;
    const d = cuentaPorId(a.cuenta_destino_id)?.tipo;
    // hacia ahorro/inversion suma; de regreso a cuentas liquidas resta
    aportado += esAhorro(o) && !esAhorro(d) ? -Number(a.monto) : Number(a.monto);
  }
  const actual = Number(meta.ahorrado_inicial) + aportado;
  // ritmo: promedio de aportes de los ultimos 3 meses completos + el actual prorrateado no; solo 3 completos
  const desde = sumarMeses(hoyISO().slice(0, 7), -3) + '-01';
  const hasta = hoyISO().slice(0, 7) + '-01';
  const ritmo = estado.aportesMeta
    .filter((a) => a.meta_id === meta.id && a.fecha >= desde && a.fecha < hasta)
    .reduce((x, a) => x + Number(a.monto), 0) / 3;
  const cuenta = cuentaPorId(meta.cuenta_id);
  return { actual, ritmo, tasa: Number(cuenta?.tasa_anual || 0), tope: cuenta?.tope_rendimiento ? Number(cuenta.tope_rendimiento) : null, cuenta };
}

function ingresoPromedio() {
  const desde = sumarMeses(hoyISO().slice(0, 7), -3) + '-01';
  const hasta = hoyISO().slice(0, 7) + '-01';
  const total = estado.historial.filter((m) => m.tipo === 'ingreso' && m.fecha >= desde && m.fecha < hasta)
    .reduce((x, m) => x + Number(m.monto), 0);
  return total / 3;
}

function apartadoPromedio() {
  const desde = sumarMeses(hoyISO().slice(0, 7), -3) + '-01';
  const hasta = hoyISO().slice(0, 7) + '-01';
  let total = 0;
  for (const m of estado.historial) {
    if (m.tipo !== 'transferencia' || m.fecha < desde || m.fecha >= hasta) continue;
    const o = cuentaPorId(m.cuenta_id)?.tipo;
    const d = cuentaPorId(m.cuenta_destino_id)?.tipo;
    if (esAhorro(d) && !esAhorro(o)) total += Number(m.monto);
    if (esAhorro(o) && !esAhorro(d)) total -= Number(m.monto);
  }
  return Math.max(0, total / 3);
}

function textoMeses(n) {
  if (n === 0) return 'ya';
  const fecha = capitalizar(mesLargo(sumarMeses(hoyISO().slice(0, 7), n)));
  return `en ${n} ${n === 1 ? 'mes' : 'meses'} (${fecha})`;
}

function analisisMeta(meta) {
  const p = progresoMeta(meta);
  const objetivo = Number(meta.monto_objetivo);
  const falta = Math.max(0, objetivo - p.actual);
  const lineasTxt = [];
  if (meta.completada || falta === 0) {
    lineasTxt.push('Meta alcanzada.');
  } else {
    if (meta.fecha_objetivo) {
      const meses = mesesHasta(hoyISO(), meta.fecha_objetivo);
      const necesario = aporteNecesario({ objetivo, saldo: p.actual, meses, tasaAnual: p.tasa });
      const ing = ingresoPromedio();
      lineasTxt.push(`Para llegar el ${new Date(meta.fecha_objetivo + 'T00:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })} necesitas apartar <b class="dinero">${fmt.format(necesario)}</b> al mes${p.tasa ? ` (ya contando ${p.tasa}% de rendimiento)` : ''}.`);
      if (ing > 0 && necesario > ing * 0.4) {
        lineasTxt.push(`<span class="alerta">Eso es el ${Math.round((necesario / ing) * 100)}% de tu ingreso promedio. Poco realista: mueve la fecha o baja el monto.</span>`);
      }
    }
    if (p.ritmo > 0) {
      const n = mesesParaMeta({ objetivo, saldo: p.actual, aporteMensual: p.ritmo, tasaAnual: p.tasa, tope: p.tope });
      lineasTxt.push(n === null
        ? 'A tu ritmo actual no llegas.'
        : `A tu ritmo (<span class="dinero">${fmt.format(p.ritmo)}</span>/mes en promedio) llegas ${textoMeses(n)}.`);
    } else {
      lineasTxt.push('No has aportado en los últimos 3 meses; sin aportes no hay fecha estimada.');
    }
  }
  return { ...p, objetivo, falta, pct: Math.min(1, Math.max(0, p.actual / objetivo)), lineas: lineasTxt };
}

function renderMetas() {
  const cont = $('#lista-metas');
  if (!estado.metas.length) {
    cont.innerHTML = '<p class="nota centrada">Aún no tienes metas. Crea la primera abajo o desde el simulador.</p>';
    return;
  }
  const orden = [...estado.metas].sort((a, b) => Number(a.completada) - Number(b.completada));
  // Chequeo de consistencia: lo asignado a metas no puede superar el saldo real de la cuenta
  const porCuenta = new Map();
  for (const m of estado.metas) {
    if (m.completada || !m.cuenta_id) continue;
    porCuenta.set(m.cuenta_id, (porCuenta.get(m.cuenta_id) || 0) + progresoMeta(m).actual);
  }
  const avisos = [...porCuenta.entries()].map(([id, asignado]) => {
    const saldo = Number(estado.saldos.find((s) => s.id === id)?.saldo ?? 0);
    return asignado > saldo + 0.5
      ? `<p class="nota alerta-suave">Tus metas dicen tener <span class="dinero">${fmt.format(asignado)}</span> en ${esc(nombreCuenta(id))}, pero su saldo es <span class="dinero">${fmt.format(saldo)}</span>. Estás contando el mismo dinero dos veces: revisa el "Ya tengo" de cada meta.</p>`
      : '';
  }).join('');
  cont.innerHTML = avisos + orden.map((m) => {
    const a = analisisMeta(m);
    return `
      <article class="tarjeta meta ${m.completada ? 'completada' : ''}">
        <div class="tarjeta-titulo">
          <h2>${esc(m.nombre)}</h2>
          <span class="nota-titulo">${Math.round(a.pct * 100)}%</span>
        </div>
        <p class="cifra-media"><span class="dinero">${fmt.format(a.actual)}</span><span class="de-meta"> de <span class="dinero">${fmt.format(a.objetivo)}</span></span></p>
        <div class="progreso"><div style="width:${a.pct * 100}%"></div></div>
        <p class="nota">${a.cuenta ? `Guardado en ${esc(a.cuenta.nombre)}${a.tasa ? ` al ${a.tasa}% anual` : ''}. ` : ''}${a.falta ? `Faltan <span class="dinero">${fmt.format(a.falta)}</span>.` : ''}</p>
        ${a.lineas.map((l) => `<p class="nota">${l}</p>`).join('')}
        <div class="botones fila-botones">
          ${m.completada ? '' : `<button class="boton primario chico" data-accion="aportar-meta" data-id="${m.id}">Aportar</button>`}
          <button class="mini" data-accion="completar-meta" data-id="${m.id}">${m.completada ? 'Reabrir' : 'Marcar cumplida'}</button>
          <button class="mini peligro" data-accion="borrar-meta" data-id="${m.id}">Borrar</button>
        </div>
      </article>`;
  }).join('');
}

function renderMetasInicio() {
  const activas = estado.metas.filter((m) => !m.completada).slice(0, 3);
  $('#tarjeta-metas-inicio').hidden = !activas.length;
  $('#metas-inicio').innerHTML = activas.map((m) => {
    const a = analisisMeta(m);
    return `
      <li>
        <div class="barra-texto"><span>${esc(m.nombre)}</span><span><span class="dinero">${fmt.format(a.actual)}</span> de <span class="dinero">${fmt.format(a.objetivo)}</span></span></div>
        <div class="progreso delgado"><div style="width:${a.pct * 100}%"></div></div>
      </li>`;
  }).join('');
}

$('#f-meta').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const objetivo = parseMonto(f.objetivo.value);
  const inicial = f.inicial.value.trim() ? parseMonto(f.inicial.value) : 0;
  if (!(objetivo > 0)) return toast('Escribe un monto objetivo mayor a cero.', true);
  if (Number.isNaN(inicial) || inicial < 0) return toast('Monto inicial inválido.', true);
  if (f.fecha.value && f.fecha.value <= hoyISO()) return toast('La fecha límite debe ser futura.', true);
  try {
    await q(sb.from('metas').insert({
      user_id: estado.usuarioId, nombre: f.nombre.value.trim(), monto_objetivo: objetivo,
      ahorrado_inicial: inicial, fecha_objetivo: f.fecha.value || null, cuenta_id: f.cuenta.value || null,
    }));
    f.reset();
    toast('Meta creada');
    await cargarTodo();
  } catch (err) { console.error(err); }
});

// Pestañas Metas / Simulador
$$('.pestanas button').forEach((b) => b.addEventListener('click', () => {
  $$('.pestanas button').forEach((x) => x.classList.toggle('activo', x === b));
  $$('.panel').forEach((p) => (p.hidden = p.id !== b.dataset.panel));
  if (b.dataset.panel === 'p-simulador') prellenarSimulador();
}));

// ================================================================ Simulador de compra
function prellenarSimulador() {
  const f = $('#f-sim');
  const ahorro = estado.saldos.filter((s) => s.activa && esAhorro(s.tipo)).reduce((a, s) => a + Number(s.saldo), 0);
  f.ahorrado.placeholder = ahorro > 0 ? `${ahorro.toFixed(2)} (en tus cajitas)` : '0.00';
  const prom = apartadoPromedio();
  f.aporte.placeholder = prom > 0 ? `${prom.toFixed(2)} (tu promedio)` : '0.00';
  const mejor = Math.max(0, ...estado.cuentas.filter((c) => c.activa).map((c) => Number(c.tasa_anual) || 0));
  if (!f.dataset.tocado && mejor) f.tasa.value = mejor;
}
$('#f-sim').addEventListener('input', (e) => { e.currentTarget.dataset.tocado = '1'; });

let ultimaSim = null;
function valorCampo(input, porDefecto = 0) {
  if (!input.value.trim()) {
    const ph = parseFloat(input.placeholder);
    return Number.isFinite(ph) && /\(/.test(input.placeholder) ? ph : porDefecto;
  }
  return parseMonto(input.value);
}

$('#f-sim').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const precio = parseMonto(f.precio.value);
  if (!(precio > 0)) return toast('Escribe el precio.', true);
  const precioMSI = f.precio_msi.value.trim() ? parseMonto(f.precio_msi.value) : precio;
  const ahorrado = valorCampo(f.ahorrado);
  const aporte = valorCampo(f.aporte);
  const plazo = Number(f.plazo.value);
  const tasa = parseMonto(f.tasa.value) || 0;
  const tasaCred = f.tasa_credito.value.trim() ? parseMonto(f.tasa_credito.value) : null;
  if ([precioMSI, ahorrado, aporte, tasa].some((v) => Number.isNaN(v) || v < 0)) return toast('Revisa los montos.', true);
  const nombre = f.nombre.value.trim() || 'tu compra';
  const ingreso = ingresoPromedio();
  // Si la tasa es la de una cuenta con tope (Cajita Turbo), respeta el tope y lo demas rinde a la mejor tasa sin tope
  const conTope = estado.cuentas.find((c) => c.activa && Number(c.tasa_anual) === tasa && c.tope_rendimiento);
  const tope = conTope ? Number(conTope.tope_rendimiento) : null;
  const tasaExcedente = tope ? Math.max(0, ...estado.cuentas.filter((c) => c.activa && !c.tope_rendimiento).map((c) => Number(c.tasa_anual) || 0)) : 0;

  // 1) Juntarlo y pagar de contado
  const meses = mesesParaMeta({ objetivo: precio, saldo: ahorrado, aporteMensual: aporte, tasaAnual: tasa, tope });
  let contado;
  if (meses === 0) {
    contado = `Ya tienes el dinero para pagarlo de contado.`;
  } else if (meses === null) {
    contado = `Sin ahorrar nada al mes no llegas. Escribe cuánto puedes apartar.`;
  } else {
    const proy = proyectarSaldo({ saldoInicial: ahorrado, aporteMensual: aporte, tasaAnual: tasa, meses, tope, tasaExcedente });
    const intereses = proy.at(-1).intereses;
    contado = `Lo juntas ${textoMeses(meses)}. En el camino tu ahorro genera ≈ <b class="dinero">${fmt.format(intereses)}</b> de rendimiento.`;
  }

  // 2) Meses sin intereses
  const pago = precioMSI / plazo;
  const sobreprecio = precioMSI - precio;
  let msi = `<p>Pagarías <b class="dinero">${fmt.format(pago)}</b> al mes durante ${plazo} meses${sobreprecio > 0 ? `, y el precio sube <b class="dinero">${fmt.format(sobreprecio)}</b> por pagar a meses` : ''}.</p>`;
  let veredicto = '';
  if (ahorrado >= precioMSI) {
    const s = simularMSI({ precioMSI, meses: plazo, tasaAnual: tasa, tope, tasaExcedente });
    const neto = s.ganancia - sobreprecio;
    msi += `<p>Si dejas el dinero en tu cajita y de ahí pagas cada mes, ganas ≈ <b class="dinero">${fmt.format(s.ganancia)}</b> en rendimientos.</p>`;
    veredicto = neto > 0
      ? `A meses te conviene por ≈ <b class="dinero">${fmt.format(neto)}</b>, <b>solo si</b> pagas cada mensualidad completa y a tiempo. Un pago atrasado se come esa ganancia.`
      : `De contado te conviene: el sobreprecio (<span class="dinero">${fmt.format(sobreprecio)}</span>) es mayor que lo que te daría la cajita.`;
  } else {
    const usoAhorro = aporte > 0 ? pago / aporte : Infinity;
    msi += `<p>No tienes el total ahorrado, así que la mensualidad sale de tu flujo de cada mes.</p>`;
    if (aporte > 0 && pago <= aporte) {
      msi += `<p>La mensualidad cabe en lo que ahorras al mes (usa el ${Math.round(usoAhorro * 100)}%), pero mientras pagas dejas de apartar para otras metas.</p>`;
    } else {
      msi += `<p class="alerta">La mensualidad supera lo que puedes ahorrar al mes${aporte > 0 ? ` por <span class="dinero">${fmt.format(pago - aporte)}</span>` : ''}. Ahí empieza la deuda que no se paga completa.</p>`;
    }
    veredicto = meses !== null && meses <= plazo
      ? `Lo juntas antes de terminar de pagarlo a meses (${meses} vs ${plazo} meses). Si puedes esperar, ahorrar primero es lo más seguro.`
      : `Comprar a MSI sin tener el dinero es adelantar gasto futuro: funciona solo si tu ingreso es estable los ${plazo} meses.`;
  }
  if (ingreso > 0) msi += `<p class="nota">La mensualidad es el ${Math.round((pago / ingreso) * 100)}% de tu ingreso promedio (${fmt.format(ingreso)}/mes).</p>`;

  // 3) A meses con intereses
  let credito = '';
  if (tasaCred > 0) {
    const c = simularCredito({ precio, meses: plazo, tasaAnual: tasaCred });
    credito = `
      <article class="tarjeta">
        <h2>A ${plazo} meses con intereses (${tasaCred}% anual + IVA)</h2>
        <p>Pago de <b class="dinero">${fmt.format(c.pago)}</b> al mes; en total pagas <b class="dinero">${fmt.format(c.total)}</b>.</p>
        <p class="alerta">Son <span class="dinero">${fmt.format(c.intereses)}</span> de intereses: ${Math.round((c.intereses / precio) * 100)}% más caro que de contado.</p>
      </article>`;
  }

  ultimaSim = { nombre, precio, ahorrado, meses };
  const horizonte = Math.min(60, Math.max(plazo, meses ?? 24, 6));
  const camino = proyectarSaldo({ saldoInicial: ahorrado, aporteMensual: aporte, tasaAnual: tasa, meses: horizonte, tope, tasaExcedente });
  const hoyYm = hoyISO().slice(0, 7);
  $('#resultado-sim').innerHTML = `
    <article class="tarjeta veredicto"><h2>En resumen</h2><p>${veredicto || contado}</p></article>
    <article class="tarjeta">
      <h2>Juntarlo y pagar de contado</h2>
      <p>${contado}</p>
      <div id="g-sim"></div>
    </article>
    <article class="tarjeta">
      <h2>A ${plazo} meses sin intereses</h2>
      ${msi}
    </article>
    ${credito}
    <p class="nota centrada">Cálculo con rendimiento ${tasa}% anual${tope ? ` hasta ${fmt.format(tope)} (lo demás al ${tasaExcedente}%)` : ''}, capitalización diaria y antes de impuestos. Las tasas cambian: no es una garantía.</p>
    <button class="boton secundario ancho" data-accion="meta-desde-sim">Convertir en meta</button>`;
  area($('#g-sim'), {
    valores: camino.map((p) => p.saldo),
    etiquetasX: camino.map((p) => capitalizar(fmtMesCorto.format(new Date(sumarMeses(hoyYm, p.mes) + '-15T00:00:00Z')).replace('.', ''))),
    marcasX: [0, Math.round(horizonte / 2), horizonte],
    color: SERIES.ahorro,
    nombre: 'Ahorro',
    referencia: { valor: precio, nombre: 'Precio' },
    etiqueta: `Proyección de tu ahorro para ${nombre}`,
    formato: (v) => fmt.format(v),
  });
  $('#resultado-sim').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

async function crearMetaDesdeSimulacion() {
  if (!ultimaSim) return;
  const { nombre, precio, ahorrado, meses } = ultimaSim;
  const fecha = meses ? sumarMeses(hoyISO().slice(0, 7), meses) + '-28' : null;
  const cajita = estado.cuentas
    .filter((c) => c.activa && esAhorro(c.tipo))
    .sort((a, b) => Number(b.tasa_anual) - Number(a.tasa_anual))[0];
  try {
    await q(sb.from('metas').insert({
      user_id: estado.usuarioId, nombre: capitalizar(nombre === 'tu compra' ? 'Compra' : nombre), monto_objetivo: precio,
      ahorrado_inicial: Math.min(ahorrado, precio), fecha_objetivo: fecha, cuenta_id: cajita?.id ?? null,
    }));
    toast('Meta creada');
    await cargarTodo();
    $('.pestanas button[data-panel="p-metas"]').click();
  } catch (err) { console.error(err); }
}

// ================================================================ Rendimiento
function renderRendimiento() {
  const conTasa = estado.saldos.filter((s) => s.activa && Number(s.tasa_anual) > 0);
  const tarjeta = $('#tarjeta-rendimiento');
  if (!conTasa.length) {
    $('#rend-resumen').innerHTML = '<p class="nota">Ninguna cuenta tiene rendimiento. Agrega tu Cajita con la plantilla de Nu o usa el botón "Tasa" en una cuenta.</p>';
    $('#g-rendimiento').innerHTML = '';
    $('#rend-nota').textContent = '';
    tarjeta.querySelector('.sim-rend').hidden = true;
    return;
  }
  tarjeta.querySelector('.sim-rend').hidden = false;
  let mes = 0;
  let anio = 0;
  const avisos = [];
  const filas = conTasa.map((s) => {
    const tope = s.tope_rendimiento ? Number(s.tope_rendimiento) : null;
    const r = rendimientoCuenta(Math.max(0, Number(s.saldo)), Number(s.tasa_anual), tope);
    mes += r.mes;
    anio += r.anio;
    if (r.excedente > 0) avisos.push(`En ${esc(s.nombre)} tienes <span class="dinero">${fmt.format(r.excedente)}</span> por encima del tope de <span class="dinero">${fmt.format(tope)}</span>; esa parte no gana ${Number(s.tasa_anual)}%.`);
    if (/turbo/i.test(s.nombre)) avisos.push('La Cajita Turbo solo paga 13% si haces al menos una compra al mes con tu tarjeta Nu.');
    return `<li><span class="mov-texto"><b>${esc(s.nombre)}</b><small>${Number(s.tasa_anual)}% anual${tope ? ` hasta ${dineroCorto(tope)}` : ''}</small></span>
      <span class="derecha"><strong class="dinero positivo">+${fmt.format(r.mes)}/mes</strong><small class="dinero">${fmt.format(s.saldo)}</small></span></li>`;
  });
  $('#rend-resumen').innerHTML = `
    <div class="chips">
      <div class="chip"><span>Al mes</span><strong class="dinero positivo">+${fmt.format(mes)}</strong></div>
      <div class="chip"><span>En un año</span><strong class="dinero positivo">+${fmt.format(anio)}</strong></div>
    </div>
    <ul class="lista compacta">${filas.join('')}</ul>
    ${avisos.map((a) => `<p class="nota alerta-suave">${a}</p>`).join('')}`;
  pintarProyeccionRendimiento(conTasa);
}

function pintarProyeccionRendimiento(conTasa = estado.saldos.filter((s) => s.activa && Number(s.tasa_anual) > 0)) {
  if (!conTasa.length) return;
  const input = $('#rend-aporte');
  if (!input.dataset.tocado) {
    const prom = apartadoPromedio();
    input.placeholder = prom > 0 ? `${prom.toFixed(2)} (tu promedio)` : '0.00';
  }
  const aporte = valorCampo(input);
  const meses = Number($('#rend-meses').value);
  // El aporte va a la cuenta con mejor tasa; si tiene tope, lo que se pase rinde a la mejor tasa sin tope
  const orden = [...conTasa].sort((a, b) => Number(b.tasa_anual) - Number(a.tasa_anual));
  const sinTope = orden.filter((s) => !s.tope_rendimiento);
  const tasaExcedente = sinTope.length ? Number(sinTope[0].tasa_anual) : 0;
  const total = new Array(meses + 1).fill(0);
  let intereses = 0;
  orden.forEach((s, i) => {
    const p = proyectarSaldo({
      saldoInicial: Math.max(0, Number(s.saldo)), aporteMensual: i === 0 ? aporte : 0, tasaAnual: Number(s.tasa_anual),
      meses, tope: s.tope_rendimiento ? Number(s.tope_rendimiento) : null, tasaExcedente,
    });
    p.forEach((pt, k) => (total[k] += pt.saldo));
    intereses += p.at(-1).intereses;
  });
  const hoyYm = hoyISO().slice(0, 7);
  area($('#g-rendimiento'), {
    valores: total,
    etiquetasX: total.map((_, k) => capitalizar(mesLargo(sumarMeses(hoyYm, k)))),
    marcasX: [0, Math.round(meses / 2), meses],
    color: SERIES.ahorro,
    nombre: 'Saldo',
    etiqueta: 'Proyección del saldo en cuentas con rendimiento',
    formato: (v) => fmt.format(v),
  });
  // etiquetas cortas en el eje
  $$('#g-rendimiento text.eje').forEach((t) => { if (/\d{4}/.test(t.textContent)) t.textContent = t.textContent.replace(/ de (\d{4})/, ' $1').replace(/^(\w{3})\w*/, '$1'); });
  $('#rend-nota').innerHTML = `En ${meses} meses tendrías ≈ <b class="dinero">${fmt.format(total.at(-1))}</b>, de los cuales <b class="dinero">${fmt.format(intereses)}</b> serían rendimiento. Supone tasas constantes; Nu las ajusta cuando Banxico mueve la suya.`;
}
$('#rend-aporte').addEventListener('input', (e) => { e.target.dataset.tocado = e.target.value ? '1' : ''; pintarProyeccionRendimiento(); });
$('#rend-meses').addEventListener('change', () => pintarProyeccionRendimiento());

// ================================================================ PWA
irA('inicio');
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker:', e));
}
