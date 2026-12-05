// node tests/test_finanzas.mjs
import assert from 'node:assert/strict';
import {
  interesPeriodo, rendimientoCuenta, proyectarSaldo, mesesParaMeta, aporteNecesario,
  simularMSI, simularCredito, sumarMeses, mesesHasta,
} from '../docs/finanzas.js';

const cerca = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// 25,000 a 13% con capitalizacion diaria ~ 13.88% efectivo (coincide con la GAT nominal que publica Nu)
cerca(interesPeriodo(25000, 13, 365), 25000 * 0.1388, 5);
// Nu dice ~ $1,669 en 6 meses con $25,000
cerca(interesPeriodo(25000, 13, 182.5), 1669, 15);

// El tope: lo que pasa de 25,000 no gana 13%
const r = rendimientoCuenta(30000, 13, 25000);
cerca(r.anio, interesPeriodo(25000, 13, 365));
assert.equal(r.excedente, 5000);

// Proyeccion sin tasa = aportes lineales
const p = proyectarSaldo({ saldoInicial: 1000, aporteMensual: 500, tasaAnual: 0, meses: 4 });
assert.equal(p.length, 5);
assert.equal(p.at(-1).saldo, 3000);

// Meses para meta
assert.equal(mesesParaMeta({ objetivo: 3000, saldo: 1000, aporteMensual: 500 }), 4);
assert.equal(mesesParaMeta({ objetivo: 3000, saldo: 3000, aporteMensual: 0 }), 0);
assert.equal(mesesParaMeta({ objetivo: 3000, saldo: 0, aporteMensual: 0, tasaAnual: 13 }), null);
assert.ok(mesesParaMeta({ objetivo: 20000, saldo: 0, aporteMensual: 1500, tasaAnual: 13 }) < 14);

// Aporte necesario: sin tasa es division simple; con tasa, menor
cerca(aporteNecesario({ objetivo: 12000, meses: 12 }), 1000, 0.01);
assert.ok(aporteNecesario({ objetivo: 12000, meses: 12, tasaAnual: 13 }) < 1000);
// Y ese aporte efectivamente alcanza la meta
const ap = aporteNecesario({ objetivo: 12000, saldo: 2000, meses: 10, tasaAnual: 13 });
assert.equal(mesesParaMeta({ objetivo: 12000, saldo: 2000, aporteMensual: ap + 0.01, tasaAnual: 13 }), 10);

// MSI: el saldo llega a ~0 y la ganancia es positiva
const msi = simularMSI({ precioMSI: 18000, meses: 12, tasaAnual: 13, tope: 25000 });
cerca(msi.pago, 1500, 0.01);
assert.ok(msi.ganancia > 600 && msi.ganancia < 1400, String(msi.ganancia));
assert.equal(simularMSI({ precioMSI: 1200, meses: 12, tasaAnual: 0 }).ganancia, 0);

// Credito: tasa 0 = sin intereses; con tasa hay intereses e IVA los aumenta
assert.equal(simularCredito({ precio: 1200, meses: 12, tasaAnual: 0 }).intereses, 0);
const c1 = simularCredito({ precio: 10000, meses: 12, tasaAnual: 60, iva: false });
const c2 = simularCredito({ precio: 10000, meses: 12, tasaAnual: 60, iva: true });
assert.ok(c2.intereses > c1.intereses && c1.intereses > 0);

// Fechas
assert.equal(sumarMeses('2026-12', 1), '2027-01');
assert.equal(sumarMeses('2026-12', 13), '2028-01');
assert.equal(sumarMeses('2026-01', -1), '2025-12');
assert.equal(mesesHasta('2026-12-04', '2027-06-04'), 6);
assert.equal(mesesHasta('2026-12-04', '2027-06-01'), 5);

console.log('Pruebas financieras OK');
