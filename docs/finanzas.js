// Calculos financieros puros (sin DOM ni red) para poder probarlos.
// Convencion: tasas anuales en porcentaje (13 = 13%), capitalizacion diaria como en Nu.

const DIAS_MES = 365 / 12;

/** Interes de un periodo de `dias` sobre `saldo`, respetando un tope que gana `tasa`
 *  y una tasa opcional para el excedente. */
export function interesPeriodo(saldo, tasaAnual, dias, tope = null, tasaExcedente = 0) {
  if (saldo <= 0) return 0;
  const f = (t) => Math.pow(1 + t / 100 / 365, dias) - 1;
  const base = tope ? Math.min(saldo, tope) : saldo;
  const resto = tope ? Math.max(0, saldo - tope) : 0;
  return base * f(tasaAnual) + resto * f(tasaExcedente);
}

/** Rendimiento estimado de una cuenta: al dia, al mes y al año (sin aportes). */
export function rendimientoCuenta(saldo, tasaAnual, tope = null) {
  return {
    dia: interesPeriodo(saldo, tasaAnual, 1, tope),
    mes: interesPeriodo(saldo, tasaAnual, DIAS_MES, tope),
    anio: interesPeriodo(saldo, tasaAnual, 365, tope),
    excedente: tope ? Math.max(0, saldo - tope) : 0,
  };
}

/** Proyeccion mes a mes con aporte al final de cada mes. Devuelve meses + 1 puntos (incluye el mes 0). */
export function proyectarSaldo({ saldoInicial, aporteMensual = 0, tasaAnual = 0, meses = 12, tope = null, tasaExcedente = 0 }) {
  const puntos = [{ mes: 0, saldo: saldoInicial, intereses: 0, aportado: 0 }];
  let saldo = saldoInicial;
  let intereses = 0;
  for (let m = 1; m <= meses; m++) {
    const i = interesPeriodo(saldo, tasaAnual, DIAS_MES, tope, tasaExcedente);
    intereses += i;
    saldo += i + aporteMensual;
    puntos.push({ mes: m, saldo, intereses, aportado: aporteMensual * m });
  }
  return puntos;
}

/** Meses para juntar `objetivo`. null si con esos datos no se llega en 50 años. */
export function mesesParaMeta({ objetivo, saldo = 0, aporteMensual = 0, tasaAnual = 0, tope = null }) {
  if (saldo >= objetivo) return 0;
  if (aporteMensual <= 0 && (tasaAnual <= 0 || saldo <= 0)) return null;
  let s = saldo;
  for (let m = 1; m <= 600; m++) {
    s += interesPeriodo(s, tasaAnual, DIAS_MES, tope) + aporteMensual;
    if (s >= objetivo - 0.005) return m;
  }
  return null;
}

/** Aporte mensual necesario para juntar `objetivo` en `meses`, con rendimiento (sin tope). */
export function aporteNecesario({ objetivo, saldo = 0, meses, tasaAnual = 0 }) {
  if (meses <= 0) return Math.max(0, objetivo - saldo);
  const i = Math.pow(1 + tasaAnual / 100 / 365, DIAS_MES) - 1;
  const crece = Math.pow(1 + i, meses);
  const falta = objetivo - saldo * crece;
  if (falta <= 0) return 0;
  return i === 0 ? falta / meses : (falta * i) / (crece - 1);
}

/**
 * Meses sin intereses teniendo el dinero completo guardado:
 * el saldo rinde mientras pagas una mensualidad al final de cada mes.
 */
export function simularMSI({ precioMSI, meses, tasaAnual = 0, tope = null, tasaExcedente = 0 }) {
  const pago = precioMSI / meses;
  let saldo = precioMSI;
  let ganancia = 0;
  const tabla = [];
  for (let m = 1; m <= meses; m++) {
    const i = interesPeriodo(saldo, tasaAnual, DIAS_MES, tope, tasaExcedente);
    ganancia += i;
    saldo = saldo + i - pago;
    tabla.push({ mes: m, pago, interes: i, saldo: Math.max(saldo, 0) });
  }
  return { pago, ganancia, sobrante: Math.max(saldo, 0), tabla };
}

/**
 * Compra a meses CON intereses (tarjeta de credito): pago fijo, tasa mensual = anual/12.
 * En Mexico los intereses de tarjeta causan IVA (16%), por eso se incluye por defecto.
 */
export function simularCredito({ precio, meses, tasaAnual, iva = true }) {
  const i = (tasaAnual / 100 / 12) * (iva ? 1.16 : 1);
  const pago = i === 0 ? precio / meses : (precio * i) / (1 - Math.pow(1 + i, -meses));
  const total = pago * meses;
  return { pago, total, intereses: total - precio };
}

/** Suma de "mes" (YYYY-MM) + n meses -> "YYYY-MM". */
export function sumarMeses(ym, n) {
  let [y, m] = ym.split('-').map(Number);
  m += n;
  y += Math.floor((m - 1) / 12);
  m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
}

/** Meses completos entre hoy (YYYY-MM-DD) y una fecha objetivo; minimo 1. */
export function mesesHasta(hoyISO, fechaISO) {
  const [y1, m1, d1] = hoyISO.split('-').map(Number);
  const [y2, m2, d2] = fechaISO.split('-').map(Number);
  let n = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) n -= 1;
  return Math.max(1, n);
}
