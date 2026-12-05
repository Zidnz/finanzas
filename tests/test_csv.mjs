// Pruebas de las funciones de importacion: node tests/test_csv.mjs
import assert from 'node:assert/strict';
import { parseCSV, parseMonto, parseFecha, categoriaPorReglas, aCSV, hashTexto } from '../docs/csv.js';

// parseMonto
assert.equal(parseMonto('$1,234.56'), 1234.56);
assert.equal(parseMonto('-500'), -500);
assert.equal(parseMonto('(120.00)'), -120);
assert.equal(parseMonto('1.234,56'), 1234.56);
assert.equal(parseMonto('300-'), -300);
assert.equal(parseMonto('1,234'), 1234);
assert.equal(parseMonto('12,5'), 12.5);
assert.equal(parseMonto(' MXN 99.90 '), 99.9);
assert.equal(parseMonto(''), null);
assert.ok(Number.isNaN(parseMonto('abc')));

// parseFecha
assert.equal(parseFecha('2026-12-04'), '2026-12-04');
assert.equal(parseFecha('04/12/2026'), '2026-12-04');
assert.equal(parseFecha('4-12-26'), '2026-12-04');
assert.equal(parseFecha('04 dic 2026'), '2026-12-04');
assert.equal(parseFecha('04-DIC-2026'), '2026-12-04');
assert.equal(parseFecha('31/02/2026'), null);
assert.equal(parseFecha('hola'), null);

// parseCSV: comillas, separador ; y CRLF
const filas = parseCSV('﻿Fecha;Concepto;Importe\r\n01/12/2026;"OXXO; SUC 12";-45.50\r\n02/12/2026;"Pago ""Nu""";1,000.00\r\n\r\n');
assert.deepEqual(filas, [
  ['Fecha', 'Concepto', 'Importe'],
  ['01/12/2026', 'OXXO; SUC 12', '-45.50'],
  ['02/12/2026', 'Pago "Nu"', '1,000.00'],
]);
assert.equal(parseCSV('a,b\n1,"x,y"').at(-1)[1], 'x,y');

// Reglas (ignora mayusculas y acentos, respeta el tipo)
const cats = new Map([['c1', { id: 'c1', tipo: 'gasto' }], ['c2', { id: 'c2', tipo: 'ingreso' }]]);
const reglas = [{ patron: 'oxxo', categoria_id: 'c1' }, { patron: 'nómina', categoria_id: 'c2' }];
assert.equal(categoriaPorReglas('OXXO SUC 12', reglas, 'gasto', cats), 'c1');
assert.equal(categoriaPorReglas('DEPOSITO NOMINA', reglas, 'ingreso', cats), 'c2');
assert.equal(categoriaPorReglas('OXXO SUC 12', reglas, 'ingreso', cats), null);

// Exportacion
assert.equal(aCSV([['a', 'b,c', 'd"e']]), 'a,"b,c","d""e"');

// Hash deterministico
assert.equal(await hashTexto('x'), await hashTexto('x'));
assert.notEqual(await hashTexto('x|1'), await hashTexto('x|2'));

console.log('Todas las pruebas pasaron');
