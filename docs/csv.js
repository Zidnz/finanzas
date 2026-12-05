// Utilidades puras para importar estados de cuenta (sin dependencias, testeables).

/** Parsea CSV con comillas; detecta separador , ; o tab si no se indica. */
export function parseCSV(texto, sep) {
  texto = texto.replace(/^﻿/, '');
  if (!sep) {
    const primera = texto.split(/\r?\n/, 1)[0];
    sep = [',', ';', '\t']
      .map((s) => [s, primera.split(s).length])
      .sort((a, b) => b[1] - a[1])[0][0];
  }
  const filas = [];
  let fila = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; } else comillas = false;
      } else campo += c;
    } else if (c === '"') {
      comillas = true;
    } else if (c === sep) {
      fila.push(campo); campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else {
      campo += c;
    }
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((x) => x.trim() !== ''));
}

/**
 * Convierte "$1,234.56", "-500", "(120.00)", "1.234,56", "300-" a numero con signo.
 * Devuelve null si esta vacio y NaN si no se puede leer.
 */
export function parseMonto(s) {
  if (s === null || s === undefined) return null;
  let t = String(s).trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  t = t.replace(/MXN|\$|\s/gi, '');
  if (t.endsWith('-')) { neg = !neg; t = t.slice(0, -1); }
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
  if (t.startsWith('+')) t = t.slice(1);
  const lc = t.lastIndexOf(',');
  const ld = t.lastIndexOf('.');
  if (lc > ld && /,\d{1,2}$/.test(t)) {
    t = t.replace(/\./g, '').replace(',', '.');       // formato 1.234,56
  } else {
    t = t.replace(/,/g, '');                           // formato 1,234.56
  }
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  const v = Number(t);
  return neg ? -v : v;
}

const MESES = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
  jan: 1, apr: 4, aug: 8, dec: 12,
};

function iso(y, mo, d) {
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null;       // ej. 31/02
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Acepta 2026-12-04, 04/12/2026, 4-12-26, 04 dic 2026. Asume dia/mes (formato mexicano). */
export function parseFecha(s) {
  if (!s) return null;
  const t = String(s).trim().toLowerCase();
  let m;
  if ((m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/))) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return iso(y, +m[2], +m[1]);
  }
  if ((m = t.match(/^(\d{1,2})[-/ ]([a-z]{3})[a-z]*\.?[-/ ](\d{2,4})\b/))) {
    const mes = MESES[m[2]];
    let y = +m[3];
    if (y < 100) y += 2000;
    return mes ? iso(y, mes, +m[1]) : null;
  }
  return null;
}

/** SHA-256 en hex (requiere HTTPS o localhost). */
export async function hashTexto(texto) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Primera regla cuyo patron aparece en la descripcion (sin distinguir mayusculas/acentos). */
export function categoriaPorReglas(descripcion, reglas, tipo, categoriasPorId) {
  const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const d = norm(descripcion);
  if (!d) return null;
  for (const r of reglas) {
    const cat = categoriasPorId.get(r.categoria_id);
    if (cat && cat.tipo === tipo && d.includes(norm(r.patron))) return r.categoria_id;
  }
  return null;
}

/** Convierte filas a CSV escapando comillas. */
export function aCSV(filas) {
  const celda = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return filas.map((f) => f.map(celda).join(',')).join('\r\n');
}
