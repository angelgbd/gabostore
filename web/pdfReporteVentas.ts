import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { ReporteVentas } from '../src/negocio/ControlReporteVentas.js';

const anchoPagina = 612;
const altoPagina = 792;
const margen = 42;
const zonaReporte = 'America/Hermosillo';
const fechaCompleta = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short', timeZone: zonaReporte });
const dinero = (valor: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(valor);
const metodo = (valor: string) => ({ EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', DEPOSITO: 'Depósito', OTRO: 'Otro' })[valor as 'EFECTIVO' | 'TRANSFERENCIA' | 'DEPOSITO' | 'OTRO'] ?? valor;

function envolver(texto: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const palabras = texto.split(/\s+/);
  const lineas: string[] = [];
  let linea = '';
  for (const palabra of palabras) {
    const propuesta = linea ? `${linea} ${palabra}` : palabra;
    if (font.widthOfTextAtSize(propuesta, size) <= maxWidth || !linea) linea = propuesta;
    else { lineas.push(linea); linea = palabra; }
  }
  if (linea) lineas.push(linea);
  return lineas;
}

export async function crearReporteVentasPdf(reporte: ReporteVentas): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`GaboStore · Reporte de ventas ${reporte.desde} a ${reporte.hasta}`);
  pdf.setAuthor('GaboStore');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const negro = rgb(0.12, 0.14, 0.16);
  const gris = rgb(0.38, 0.42, 0.46);
  let pagina: PDFPage;
  let y = 0;
  const encabezado = (continuacion = false) => {
    pagina = pdf.addPage([anchoPagina, altoPagina]);
    y = altoPagina - margen;
    pagina.drawText(continuacion ? 'GaboStore · Reporte de ventas (continuación)' : 'GaboStore · Reporte de ventas', { x: margen, y, size: 17, font: negrita, color: negro });
    y -= 24;
    pagina.drawText(`Periodo ${reporte.desde} al ${reporte.hasta} · hora de Hermosillo`, { x: margen, y, size: 9, font: regular, color: gris });
    y -= 17;
    pagina.drawLine({ start: { x: margen, y }, end: { x: anchoPagina - margen, y }, thickness: 0.8, color: gris });
    y -= 21;
  };
  const espacio = (alto: number) => { if (y - alto < margen) encabezado(true); };
  const texto = (contenido: string, opciones: { size?: number; bold?: boolean; color?: typeof negro; x?: number } = {}) => {
    const font = opciones.bold ? negrita : regular;
    const size = opciones.size ?? 10;
    const lineas = envolver(contenido, font, size, anchoPagina - margen * 2);
    espacio(lineas.length * (size + 4));
    for (const linea of lineas) { pagina.drawText(linea, { x: opciones.x ?? margen, y, size, font, color: opciones.color ?? negro }); y -= size + 4; }
  };

  encabezado();
  texto('Resumen', { size: 12, bold: true });
  texto(`Ventas registradas: ${reporte.totalVentas} · Unidades vendidas: ${reporte.unidadesVendidas}`);
  texto(`Importe total: ${dinero(reporte.importeTotal)} · Ticket promedio: ${dinero(reporte.ticketPromedio)}`);
  y -= 8;
  texto('Totales por método de pago', { size: 12, bold: true });
  if (reporte.porMetodoPago.length) for (const r of reporte.porMetodoPago) texto(`${metodo(r.metodoPago)} · ${r.ventas} ventas · ${dinero(r.importe)}`);
  else texto('No se registraron ventas en este periodo.', { color: gris });
  y -= 8;
  texto('Detalle de ventas', { size: 12, bold: true });
  if (reporte.registros.length) {
    for (const venta of reporte.registros) {
      const origen = venta.pedidoId ? `Pedido #${venta.pedidoId}` : 'Venta directa';
      const referencia = venta.referenciaPago ? ` · Referencia/folio ${venta.referenciaPago}` : '';
      const unidades = `${venta.unidades} ${venta.unidades === 1 ? 'unidad' : 'unidades'}`;
      texto(`Venta #${venta.id} · ${fechaCompleta.format(new Date(venta.fecha))} · ${origen} · ${metodo(venta.metodoPago)}${referencia} · ${unidades} · ${dinero(venta.total)}`, { size: 8.5 });
      for (const item of venta.items) {
        texto(`Artículo: ${item.nombre} · ${item.tallaMedida} · ${item.cantidad} × ${dinero(item.precioUnitario)} = ${dinero(item.subtotal)}`, { size: 8, x: margen + 12 });
      }
      y -= 5;
    }
  } else texto('No se registraron ventas en este periodo.', { color: gris });

  const bytes = await pdf.save();
  return bytes;
}

export async function descargarReporteVentasPdf(reporte: ReporteVentas): Promise<void> {
  const bytes = await crearReporteVentasPdf(reporte);
  const archivo = new Blob([Uint8Array.from(bytes).buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(archivo);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `gabostore-reporte-ventas-${reporte.desde}-${reporte.hasta}.pdf`;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
