// Graficas SVG sin dependencias: lineas, barras agrupadas, dona y area.
// Reglas: marcas delgadas, una sola escala Y, leyenda siempre que hay 2+ series,
// tooltip al pasar el dedo o el cursor, y el texto nunca usa el color de la serie.

const NS = 'http://www.w3.org/2000/svg';
const compacto = new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 });
export const dineroCorto = (v) => (v < 0 ? '-$' : '$') + compacto.format(Math.abs(v));

// ---------------------------------------------------------------- tooltip compartido
let tip;
function tooltip() {
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'tooltip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  return tip;
}
function mostrarTip(html, x, y) {
  const t = tooltip();
  t.innerHTML = html;
  t.style.opacity = '1';
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  const left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
  const top = y - h - 14 < 8 ? y + 18 : y - h - 14;
  t.style.transform = `translate(${left}px, ${top}px)`;
}
function ocultarTip() { if (tip) tip.style.opacity = '0'; }
window.addEventListener('scroll', ocultarTip, { passive: true });

function el(tag, attrs = {}, padre = null) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (padre) padre.appendChild(n);
  return n;
}

function escalaBonita(max) {
  if (max <= 0) return { tope: 1, pasos: [0] };
  const paso = Math.pow(10, Math.floor(Math.log10(max / 3)));
  const opciones = [1, 2, 2.5, 5, 10].map((m) => m * paso);
  const p = opciones.find((o) => max / o <= 4) ?? opciones.at(-1);
  const tope = Math.ceil(max / p) * p;
  const pasos = [];
  for (let v = 0; v <= tope + 1e-9; v += p) pasos.push(v);
  return { tope, pasos };
}

function lienzo(contenedor, alto, etiqueta) {
  contenedor.innerHTML = '';
  const ancho = 340;
  const svg = el('svg', { viewBox: `0 0 ${ancho} ${alto}`, class: 'grafica', role: 'img', 'aria-label': etiqueta });
  contenedor.appendChild(svg);
  return { svg, ancho, alto };
}

function ejeY(svg, pasos, y, x0, x1) {
  for (const v of pasos) {
    el('line', { x1: x0, x2: x1, y1: y(v), y2: y(v), class: v === 0 ? 'base' : 'rejilla' }, svg);
    const t = el('text', { x: x0 - 6, y: y(v) + 3.5, class: 'eje', 'text-anchor': 'end' }, svg);
    t.textContent = dineroCorto(v);
  }
}

function leyenda(contenedor, items) {
  const div = document.createElement('div');
  div.className = 'leyenda';
  div.innerHTML = items.map((s) =>
    `<span><i style="background:${s.color}${s.punteada ? ';background:repeating-linear-gradient(90deg,' + s.color + ' 0 4px,transparent 4px 7px)' : ''}"></i>${s.nombre}</span>`).join('');
  contenedor.appendChild(div);
}

/** Pos. del puntero en coordenadas del viewBox. */
function puntero(svg, e) {
  const r = svg.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * 340, cx: e.clientX, cy: e.clientY };
}

// ---------------------------------------------------------------- lineas
/**
 * series: [{ nombre, color, valores: (number|null)[], punteada? }]
 * etiquetasX: string[] (mismo largo que valores), marcasX: indices a rotular
 */
export function lineas(contenedor, { series, etiquetasX, marcasX, etiqueta, formato }) {
  const { svg, ancho, alto } = lienzo(contenedor, 190, etiqueta);
  const m = { izq: 44, der: 10, arr: 10, aba: 24 };
  const n = etiquetasX.length;
  const max = Math.max(0, ...series.flatMap((s) => s.valores.filter((v) => v !== null)));
  const { tope, pasos } = escalaBonita(max);
  const x = (i) => m.izq + (n === 1 ? 0 : (i / (n - 1)) * (ancho - m.izq - m.der));
  const y = (v) => alto - m.aba - (v / tope) * (alto - m.arr - m.aba);
  ejeY(svg, pasos, y, m.izq, ancho - m.der);
  for (const i of marcasX) {
    const t = el('text', { x: x(i), y: alto - 6, class: 'eje', 'text-anchor': 'middle' }, svg);
    t.textContent = etiquetasX[i];
  }
  for (const s of series) {
    const pts = s.valores.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
    if (!pts.length) continue;
    el('polyline', { points: pts.join(' '), class: 'linea', stroke: s.color, ...(s.punteada ? { 'stroke-dasharray': '4 4' } : {}) }, svg);
    // marcador en el ultimo punto con dato
    const ult = s.valores.reduce((a, v, i) => (v !== null ? i : a), -1);
    if (!s.punteada && ult >= 0) el('circle', { cx: x(ult), cy: y(s.valores[ult]), r: 4, class: 'punto', fill: s.color }, svg);
  }
  // capa interactiva
  const guia = el('line', { y1: m.arr, y2: alto - m.aba, class: 'guia', visibility: 'hidden' }, svg);
  const puntos = series.map((s) => el('circle', { r: 4.5, class: 'punto', fill: s.color, visibility: 'hidden' }, svg));
  const zona = el('rect', { x: m.izq, y: 0, width: ancho - m.izq - m.der, height: alto, fill: 'transparent' }, svg);
  const mover = (e) => {
    const p = puntero(svg, e);
    const i = Math.max(0, Math.min(n - 1, Math.round(((p.x - m.izq) / (ancho - m.izq - m.der)) * (n - 1))));
    guia.setAttribute('x1', x(i)); guia.setAttribute('x2', x(i)); guia.setAttribute('visibility', 'visible');
    let html = `<b>${etiquetasX[i]}</b>`;
    series.forEach((s, k) => {
      const v = s.valores[i];
      if (v === null) { puntos[k].setAttribute('visibility', 'hidden'); return; }
      puntos[k].setAttribute('cx', x(i)); puntos[k].setAttribute('cy', y(v)); puntos[k].setAttribute('visibility', 'visible');
      html += `<span><i style="background:${s.color}"></i>${s.nombre}: <b>${formato(v)}</b></span>`;
    });
    mostrarTip(html, p.cx, p.cy);
  };
  zona.addEventListener('pointermove', mover);
  zona.addEventListener('pointerdown', mover);
  zona.addEventListener('pointerleave', () => { guia.setAttribute('visibility', 'hidden'); puntos.forEach((c) => c.setAttribute('visibility', 'hidden')); ocultarTip(); });
  if (series.length > 1) leyenda(contenedor, series);
}

// ---------------------------------------------------------------- barras agrupadas
/** grupos: string[]; series: [{ nombre, color, valores: number[] }] */
export function barras(contenedor, { grupos, series, etiqueta, formato }) {
  const { svg, ancho, alto } = lienzo(contenedor, 190, etiqueta);
  const m = { izq: 44, der: 6, arr: 10, aba: 24 };
  const max = Math.max(0, ...series.flatMap((s) => s.valores));
  const { tope, pasos } = escalaBonita(max);
  const y = (v) => alto - m.aba - (v / tope) * (alto - m.arr - m.aba);
  ejeY(svg, pasos, y, m.izq, ancho - m.der);
  const anchoGrupo = (ancho - m.izq - m.der) / grupos.length;
  const anchoBarra = Math.min(14, (anchoGrupo * 0.62) / series.length);
  const hueco = 2;
  grupos.forEach((g, gi) => {
    const cx = m.izq + anchoGrupo * gi + anchoGrupo / 2;
    const total = series.length * anchoBarra + (series.length - 1) * hueco;
    series.forEach((s, si) => {
      const v = s.valores[gi];
      const bx = cx - total / 2 + si * (anchoBarra + hueco);
      const h = Math.max(0, y(0) - y(v));
      if (h > 0) {
        const r = Math.min(4, h, anchoBarra / 2);
        // barra con extremo redondeado arriba y anclada a la base
        el('path', {
          d: `M${bx},${y(0)} V${y(v) + r} Q${bx},${y(v)} ${bx + r},${y(v)} H${bx + anchoBarra - r} Q${bx + anchoBarra},${y(v)} ${bx + anchoBarra},${y(v) + r} V${y(0)} Z`,
          fill: s.color, class: 'barra',
        }, svg);
      }
    });
    const t = el('text', { x: cx, y: alto - 6, class: 'eje', 'text-anchor': 'middle' }, svg);
    t.textContent = g;
    const zona = el('rect', { x: cx - anchoGrupo / 2, y: 0, width: anchoGrupo, height: alto, fill: 'transparent', class: 'zona' }, svg);
    const mover = (e) => {
      const html = `<b>${g}</b>` + series.map((s) => `<span><i style="background:${s.color}"></i>${s.nombre}: <b>${formato(s.valores[gi])}</b></span>`).join('');
      mostrarTip(html, e.clientX, e.clientY);
      zona.classList.add('activa');
    };
    zona.addEventListener('pointermove', mover);
    zona.addEventListener('pointerdown', mover);
    zona.addEventListener('pointerleave', () => { zona.classList.remove('activa'); ocultarTip(); });
  });
  if (series.length > 1) leyenda(contenedor, series);
}

// ---------------------------------------------------------------- dona
/** datos: [{ nombre, valor, color }] ya ordenados; total en el centro. */
export function dona(contenedor, { datos, etiqueta, formato, centro }) {
  contenedor.innerHTML = '';
  const caja = document.createElement('div');
  caja.className = 'dona-caja';
  contenedor.appendChild(caja);
  const svg = el('svg', { viewBox: '0 0 120 120', class: 'dona', role: 'img', 'aria-label': etiqueta });
  caja.appendChild(svg);
  const total = datos.reduce((a, d) => a + d.valor, 0);
  const r = 46;
  const circ = 2 * Math.PI * r;
  const gap = datos.length > 1 ? 2 : 0;           // separacion del color de fondo entre segmentos
  el('circle', { cx: 60, cy: 60, r, class: 'dona-fondo' }, svg);
  let acum = 0;
  for (const d of datos) {
    const largo = (d.valor / total) * circ;
    const seg = el('circle', {
      cx: 60, cy: 60, r, fill: 'none', stroke: d.color, 'stroke-width': 14,
      'stroke-dasharray': `${Math.max(0.01, largo - gap)} ${circ}`,
      'stroke-dashoffset': -acum, transform: 'rotate(-90 60 60)', class: 'dona-seg',
    }, svg);
    acum += largo;
    const mover = (e) => mostrarTip(`<b>${d.nombre}</b><span>${formato(d.valor)} · ${Math.round((d.valor / total) * 100)}%</span>`, e.clientX, e.clientY);
    seg.addEventListener('pointermove', mover);
    seg.addEventListener('pointerdown', mover);
    seg.addEventListener('pointerleave', ocultarTip);
  }
  const t1 = el('text', { x: 60, y: 57, class: 'dona-total dinero', 'text-anchor': 'middle' }, svg);
  t1.textContent = centro ?? dineroCorto(total);
  const t2 = el('text', { x: 60, y: 72, class: 'dona-sub', 'text-anchor': 'middle' }, svg);
  t2.textContent = 'gastado';
  const lista = document.createElement('ul');
  lista.className = 'dona-leyenda';
  lista.innerHTML = datos.map((d) => `
    <li><i style="background:${d.color}"></i><span>${d.nombre}</span>
    <b class="dinero">${formato(d.valor)}</b><small>${Math.round((d.valor / total) * 100)}%</small></li>`).join('');
  caja.appendChild(lista);
}

// ---------------------------------------------------------------- area con referencia
/** valores: number[] por mes; referencia: { valor, nombre } linea horizontal opcional */
export function area(contenedor, { valores, etiquetasX, marcasX, color, nombre, referencia, etiqueta, formato }) {
  const { svg, ancho, alto } = lienzo(contenedor, 170, etiqueta);
  const m = { izq: 44, der: 10, arr: 12, aba: 24 };
  const n = valores.length;
  const max = Math.max(...valores, referencia?.valor ?? 0);
  const { tope, pasos } = escalaBonita(max);
  const x = (i) => m.izq + (i / Math.max(1, n - 1)) * (ancho - m.izq - m.der);
  const y = (v) => alto - m.aba - (v / tope) * (alto - m.arr - m.aba);
  ejeY(svg, pasos, y, m.izq, ancho - m.der);
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  const defs = el('defs', {}, svg);
  const lg = el('linearGradient', { id, x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
  el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.28 }, lg);
  el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0.02 }, lg);
  const pts = valores.map((v, i) => `${x(i)},${y(v)}`);
  el('path', { d: `M${x(0)},${y(0)} L${pts.join(' L')} L${x(n - 1)},${y(0)} Z`, fill: `url(#${id})` }, svg);
  el('polyline', { points: pts.join(' '), class: 'linea', stroke: color }, svg);
  if (referencia) {
    el('line', { x1: m.izq, x2: ancho - m.der, y1: y(referencia.valor), y2: y(referencia.valor), class: 'referencia' }, svg);
    const t = el('text', { x: m.izq + 4, y: y(referencia.valor) - 5, class: 'eje fuerte', 'text-anchor': 'start' }, svg);
    t.textContent = `${referencia.nombre} ${dineroCorto(referencia.valor)}`;
  }
  for (const i of marcasX) {
    const t = el('text', { x: x(i), y: alto - 6, class: 'eje', 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, svg);
    t.textContent = etiquetasX[i];
  }
  el('circle', { cx: x(n - 1), cy: y(valores[n - 1]), r: 4, class: 'punto', fill: color }, svg);
  const guia = el('line', { y1: m.arr, y2: alto - m.aba, class: 'guia', visibility: 'hidden' }, svg);
  const punto = el('circle', { r: 4.5, class: 'punto', fill: color, visibility: 'hidden' }, svg);
  const zona = el('rect', { x: m.izq, y: 0, width: ancho - m.izq - m.der, height: alto, fill: 'transparent' }, svg);
  const mover = (e) => {
    const p = puntero(svg, e);
    const i = Math.max(0, Math.min(n - 1, Math.round(((p.x - m.izq) / (ancho - m.izq - m.der)) * (n - 1))));
    guia.setAttribute('x1', x(i)); guia.setAttribute('x2', x(i)); guia.setAttribute('visibility', 'visible');
    punto.setAttribute('cx', x(i)); punto.setAttribute('cy', y(valores[i])); punto.setAttribute('visibility', 'visible');
    mostrarTip(`<b>${etiquetasX[i]}</b><span>${nombre}: <b>${formato(valores[i])}</b></span>`, p.cx, p.cy);
  };
  zona.addEventListener('pointermove', mover);
  zona.addEventListener('pointerdown', mover);
  zona.addEventListener('pointerleave', () => { guia.setAttribute('visibility', 'hidden'); punto.setAttribute('visibility', 'hidden'); ocultarTip(); });
}
