import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coincideDetalleVenta, validarFiltrosVentas } from '../src/negocio/FiltrosVentas.js';

test('historial aplica importe mínimo, máximo y validación de rangos', () => {
  assert.deepEqual(validarFiltrosVentas({ montoMinimo: 100 }), { montoMinimo: 100 });
  assert.deepEqual(validarFiltrosVentas({ montoMaximo: 200 }), { montoMaximo: 200 });
  assert.throws(() => validarFiltrosVentas({ montoMinimo: 201, montoMaximo: 200 }), /no puede ser mayor/);
  assert.throws(() => validarFiltrosVentas({ montoMinimo: 10.001 }), /hasta dos decimales/);
});

test('historial convierte días completos de Hermosillo y rechaza fecha invertida', () => {
  assert.deepEqual(validarFiltrosVentas({ fechaDesde: '2026-12-01', fechaHasta: '2026-12-01' }), {
    desdeUtc: '2026-12-01T07:00:00.000Z', hastaUtcExclusivo: '2026-12-02T07:00:00.000Z',
  });
  assert.throws(() => validarFiltrosVentas({ fechaDesde: '2026-12-02', fechaHasta: '2026-12-01' }), /fecha inicial/);
  assert.throws(() => validarFiltrosVentas({ fechaDesde: '2026-02-30' }), /fechas válidas/);
});

test('producto y cantidad deben coincidir en el mismo renglón de la venta', () => {
  const items = [{ nombre: 'Camisa Básica', cantidad: 2 }, { nombre: 'Gorra', cantidad: 4 }];
  assert.equal(coincideDetalleVenta(items, { producto: 'camisa', cantidad: 2 }), true);
  assert.equal(coincideDetalleVenta(items, { producto: 'gorra', cantidad: 2 }), false);
  assert.equal(coincideDetalleVenta(items, { producto: 'sin coincidencias' }), false);
  assert.equal(coincideDetalleVenta(items, { cantidad: 4 }), true);
});
