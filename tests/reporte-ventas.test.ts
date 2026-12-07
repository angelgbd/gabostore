import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ControlReporteVentas, type DatosReporteVentas, type VentaReporte } from '../src/negocio/ControlReporteVentas.js';

test('reporte de ventas convierte días completos de Hermosillo y calcula resumen por método', async () => {
  let periodo: [string, string] | undefined;
  const registros: VentaReporte[] = [
    { id: 20, fecha: '2026-12-01T08:00:00.000Z', pedidoId: null, metodoPago: 'EFECTIVO', unidades: 2, total: 149.9 },
    { id: 19, fecha: '2026-12-02T06:59:59.999Z', pedidoId: 4, metodoPago: 'TRANSFERENCIA', unidades: 1, total: 20.1 },
  ];
  const datos: DatosReporteVentas = { consultarPeriodo: async (desde, hasta) => { periodo = [desde, hasta]; return registros; } };

  const reporte = await new ControlReporteVentas(datos).generar('2026-12-01', '2026-12-01');

  assert.deepEqual(periodo, ['2026-12-01T07:00:00.000Z', '2026-12-02T07:00:00.000Z']);
  assert.equal(reporte.totalVentas, 2);
  assert.equal(reporte.unidadesVendidas, 3);
  assert.equal(reporte.importeTotal, 170);
  assert.equal(reporte.ticketPromedio, 85);
  assert.deepEqual(reporte.porMetodoPago, [
    { metodoPago: 'EFECTIVO', ventas: 1, importe: 149.9 },
    { metodoPago: 'TRANSFERENCIA', ventas: 1, importe: 20.1 },
  ]);
});

test('reporte rechaza fechas inexistentes, rangos invertidos y periodos mayores a 366 días', async () => {
  let consultas = 0;
  const datos: DatosReporteVentas = { consultarPeriodo: async () => { consultas++; return []; } };
  const control = new ControlReporteVentas(datos);

  const rangos: [string, string][] = [
    ['2026-02-30', '2026-03-01'],
    ['2026-12-02', '2026-12-01'],
    ['2025-01-01', '2026-01-02'],
  ];
  for (const [desde, hasta] of rangos) await assert.rejects(control.generar(desde, hasta));
  assert.equal(consultas, 0);
});

test('reporte vacío conserva métricas en cero', async () => {
  const datos: DatosReporteVentas = { consultarPeriodo: async () => [] };
  const reporte = await new ControlReporteVentas(datos).generar('2026-12-01', '2026-12-01');

  assert.equal(reporte.totalVentas, 0);
  assert.equal(reporte.unidadesVendidas, 0);
  assert.equal(reporte.importeTotal, 0);
  assert.equal(reporte.ticketPromedio, 0);
  assert.deepEqual(reporte.porMetodoPago, []);
});
