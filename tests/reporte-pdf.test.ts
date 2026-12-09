import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { crearReporteVentasPdf } from '../web/pdfReporteVentas.js';
import type { ReporteVentas } from '../src/negocio/ControlReporteVentas.js';

test('reporte exporta un PDF válido con su periodo y pagina el detalle extenso', async () => {
  const registros = Array.from({ length: 90 }, (_, i) => ({
    id: i + 1, fecha: '2026-12-01T18:30:00.000Z', pedidoId: i % 2 ? i + 100 : null,
    metodoPago: i % 2 ? 'TRANSFERENCIA' : 'EFECTIVO', referenciaPago: i % 2 ? `TRX-${i + 1}` : '',
    unidades: i % 3 + 1, total: 149.9, items: [],
  }));
  const reporte: ReporteVentas = {
    desde: '2026-12-01', hasta: '2026-12-01', totalVentas: registros.length, unidadesVendidas: 180,
    importeTotal: 13491, ticketPromedio: 149.9,
    porMetodoPago: [{ metodoPago: 'EFECTIVO', ventas: 45, importe: 6745.5 }, { metodoPago: 'TRANSFERENCIA', ventas: 45, importe: 6745.5 }],
    registros,
  };

  const pdf = await PDFDocument.load(await crearReporteVentasPdf(reporte));

  assert.equal(pdf.getTitle(), 'GaboStore · Reporte de ventas 2026-12-01 a 2026-12-01');
  assert.ok(pdf.getPageCount() > 1);
});
