import { useState, type FormEvent } from 'react';
import type { ReporteVentas, TotalMetodoPago } from '../src/negocio/ControlReporteVentas.js';
import { solicitar, mensajeError } from './api.js';
import { Aviso, Cargando, dinero } from './componentes.js';
import './gestion.css';
import { descargarReporteVentasPdf } from './pdfReporteVentas.js';

const zonaReporte = 'America/Hermosillo';
const fechaCompleta = new Intl.DateTimeFormat('es-MX', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: zonaReporte,
});
const etiquetasMetodo: Record<string, string> = {
  EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', DEPOSITO: 'Depósito', OTRO: 'Otro',
};

function fechaLocal(valor: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zonaReporte, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(valor);
  const parte = (tipo: string) => partes.find(p => p.type === tipo)?.value ?? '';
  return `${parte('year')}-${parte('month')}-${parte('day')}`;
}

function filasCsv(reporte: ReporteVentas): string {
  const escapar = (valor: string | number) => `"${String(valor).replaceAll('"', '""')}"`;
  const filas: (string | number)[][] = [
    ['GaboStore · Reporte de ventas'],
    ['Periodo', reporte.desde, reporte.hasta],
    ['Ventas registradas', reporte.totalVentas],
    ['Unidades vendidas', reporte.unidadesVendidas],
    ['Importe total MXN', reporte.importeTotal.toFixed(2)],
    ['Ticket promedio MXN', reporte.ticketPromedio.toFixed(2)],
    [],
    ['Método de pago', 'Ventas', 'Importe MXN'],
    ...reporte.porMetodoPago.map(m => [etiquetasMetodo[m.metodoPago] ?? m.metodoPago, m.ventas, m.importe.toFixed(2)]),
    [],
    ['Venta', 'Fecha (Hermosillo)', 'Origen', 'Pedido', 'Método de pago', 'Unidades', 'Artículos vendidos', 'Total MXN'],
    ...reporte.registros.map(v => [
      v.id,
      fechaCompleta.format(new Date(v.fecha)),
      v.pedidoId ? 'Pedido' : 'Venta directa',
      v.pedidoId ?? '',
      etiquetasMetodo[v.metodoPago] ?? v.metodoPago,
      v.unidades,
      v.items.map(item => `${item.nombre} · ${item.tallaMedida}: ${item.cantidad} × ${item.precioUnitario.toFixed(2)} = ${item.subtotal.toFixed(2)}`).join(' | '),
      v.total.toFixed(2),
    ]),
  ];
  return `\uFEFF${filas.map(f => f.map(escapar).join(',')).join('\r\n')}`;
}

function descargarCsv(reporte: ReporteVentas) {
  const archivo = new Blob([filasCsv(reporte)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(archivo);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `gabostore-reporte-ventas-${reporte.desde}-${reporte.hasta}.csv`;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function MetodoPago({ registro }: { registro: TotalMetodoPago }) {
  return <li><div><strong>{etiquetasMetodo[registro.metodoPago] ?? registro.metodoPago}</strong><p>{registro.ventas} {registro.ventas === 1 ? 'venta' : 'ventas'}</p></div><strong>{dinero(registro.importe)}</strong></li>;
}

export function PantallaReporteVentas({ token }: { token: string }) {
  const hoy = fechaLocal(new Date());
  const [desde, setDesde] = useState(`${hoy.slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(hoy);
  const [reporte, setReporte] = useState<ReporteVentas | null>(null);
  const [montoMinimo, setMontoMinimo] = useState('');
  const [montoMaximo, setMontoMaximo] = useState('');
  const [producto, setProducto] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  async function generar(evento: FormEvent) {
    evento.preventDefault();
    setError('');
    setReporte(null);
    if (desde > hasta) {
      setError('La fecha inicial debe ser anterior o igual a la fecha final.');
      return;
    }
    setCargando(true);
    try {
      const datos = new URLSearchParams({ desde, hasta });
      for (const [campo, valor] of Object.entries({ montoMinimo, montoMaximo, producto, cantidad })) if (valor.trim()) datos.set(campo, valor.trim());
      setReporte(await solicitar<ReporteVentas>(`personal/reportes/ventas?${datos.toString()}`, token));
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }

  async function descargarPdf() {
    if (!reporte) return;
    setError('');
    try { await descargarReporteVentasPdf(reporte); }
    catch { setError('No se pudo generar el PDF. Conserva el reporte e inténtalo de nuevo.'); }
  }

  return <section className="reporte-ventas">
    <div className="titulo-pagina">
      <div><h1>Historial y reporte de ventas</h1><p>Consulta las ventas por periodo y revisa el detalle de los artículos.</p></div>
      {reporte && <div className="acciones-reporte"><button className="boton secundario" type="button" onClick={() => descargarCsv(reporte)}>Descargar CSV</button><button className="boton secundario" type="button" onClick={() => void descargarPdf()}>Descargar PDF</button></div>}
    </div>
    <form className="filtros-reporte" onSubmit={e => { void generar(e); }} aria-busy={cargando}>
      <label>Desde<input type="date" required value={desde} max={hoy} disabled={cargando} onChange={e => { setDesde(e.target.value); setReporte(null); }}/></label>
      <label>Hasta<input type="date" required value={hasta} max={hoy} disabled={cargando} onChange={e => { setHasta(e.target.value); setReporte(null); }}/></label>
      <label>Monto mínimo · MXN<input type="number" min="0" step="0.01" value={montoMinimo} disabled={cargando} onChange={e => { setMontoMinimo(e.target.value); setReporte(null); }}/></label>
      <label>Monto máximo · MXN<input type="number" min="0" step="0.01" value={montoMaximo} disabled={cargando} onChange={e => { setMontoMaximo(e.target.value); setReporte(null); }}/></label>
      <label>Artículo<input type="search" maxLength={120} value={producto} disabled={cargando} onChange={e => { setProducto(e.target.value); setReporte(null); }}/></label>
      <label>Cantidad de un artículo<input type="number" min="1" step="1" value={cantidad} disabled={cargando} onChange={e => { setCantidad(e.target.value); setReporte(null); }}/></label>
      <button className="boton" type="submit" disabled={cargando || !desde || !hasta}>{cargando ? 'Generando…' : 'Generar reporte'}</button>
    </form>
    {error && <Aviso error>{error}</Aviso>}
    {cargando ? <Cargando/> : reporte ? <>
      <div className="reporte-titulo-resultados"><h2>Resultados del periodo</h2><p>{reporte.desde} al {reporte.hasta} · hora de Hermosillo</p></div>
      <dl className="reporte-metricas">
        <div><dt>Ventas registradas</dt><dd>{reporte.totalVentas}</dd></div>
        <div><dt>Importe total</dt><dd>{dinero(reporte.importeTotal)}</dd></div>
        <div><dt>Unidades vendidas</dt><dd>{reporte.unidadesVendidas}</dd></div>
        <div><dt>Ticket promedio</dt><dd>{dinero(reporte.ticketPromedio)}</dd></div>
      </dl>
      <section className="reporte-metodos" aria-labelledby="reporte-metodos-titulo">
        <h2 id="reporte-metodos-titulo">Totales por método de pago</h2>
        {reporte.porMetodoPago.length ? <ul className="lista-gestion">{reporte.porMetodoPago.map(m => <MetodoPago key={m.metodoPago} registro={m}/>)}</ul> : <p className="nota">No se registraron ventas en este periodo.</p>}
      </section>
      <section className="reporte-detalle" aria-labelledby="reporte-detalle-titulo">
        <h2 id="reporte-detalle-titulo">Ventas del periodo</h2>
        {reporte.registros.length ? <div className="tabla-reporte-scroll"><table className="tabla-reporte">
          <thead><tr><th scope="col">Venta</th><th scope="col">Fecha</th><th scope="col">Origen</th><th scope="col">Método de pago</th><th scope="col">Unidades</th><th scope="col">Artículos vendidos</th><th scope="col">Total</th></tr></thead>
          <tbody>{reporte.registros.map(v => <tr key={v.id}>
            <td data-label="Venta">#{v.id}</td>
            <td data-label="Fecha">{fechaCompleta.format(new Date(v.fecha))}</td>
            <td data-label="Origen">{v.pedidoId ? `Pedido #${v.pedidoId}` : 'Venta directa'}</td>
            <td data-label="Método de pago">{etiquetasMetodo[v.metodoPago] ?? v.metodoPago}</td>
            <td data-label="Unidades">{v.unidades}</td>
            <td data-label="Artículos vendidos"><details className="detalle-articulos-reporte">
              <summary>{v.items.length} {v.items.length === 1 ? 'artículo' : 'artículos'} · ver desglose</summary>
              <ul>{v.items.map((item, indice) => <li key={`${item.nombre}-${item.tallaMedida}-${indice}`}>
                {item.nombre} · {item.tallaMedida}: {item.cantidad} × {dinero(item.precioUnitario)} = {dinero(item.subtotal)}
              </li>)}</ul>
            </details></td>
            <td data-label="Total">{dinero(v.total)}</td>
          </tr>)}</tbody>
        </table></div> : <p className="estado-vacio">No se registraron ventas en este periodo.</p>}
      </section>
    </> : <p className="nota reporte-instruccion">Elige las fechas y genera el reporte. Solo se incluyen ventas registradas dentro del periodo.</p>}
  </section>;
}
