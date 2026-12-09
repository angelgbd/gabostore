import { useEffect, useState, type FormEvent } from 'react';
import type { CarritoDetalle } from '../src/negocio/ControlCarrito.js';
import type { PedidoDetalle } from '../src/negocio/ControlGeneracionPedido.js';
import type { VentaRegistrada } from '../src/negocio/ControlVentas.js';
import { solicitar } from './api.js';
import { dinero, nombreArticulo } from './componentes.js';

export function PantallaConfirmacionPedido({ carrito, pedido, token, registrando, registrar, confirmar }: {
  carrito: CarritoDetalle | null; pedido?: PedidoDetalle | null; registrando: boolean;
  token?: string;
  registrar: (confirmaciones: number[]) => Promise<void>;
  confirmar?: (confirmaciones: number[]) => Promise<void>;
}) {
  const [confirmadas, setConfirmadas] = useState<number[]>([]);
  const [ventaExistente, setVentaExistente] = useState<VentaRegistrada | null>(null);
  const [consultaVentaCompleta, setConsultaVentaCompleta] = useState(false);
  const datos = pedido ?? carrito;
  useEffect(() => {
    let vigente = true;
    setVentaExistente(null);
    if (!pedido || !token) { setConsultaVentaCompleta(true); return; }
    setConsultaVentaCompleta(false);
    void solicitar<VentaRegistrada | null>(`personal/ventas/pedido/${pedido.id}`, token)
      .then(venta => { if (vigente) setVentaExistente(venta); })
      .catch(() => {})
      .finally(() => { if (vigente) setConsultaVentaCompleta(true); });
    return () => { vigente = false; };
  }, [pedido?.id, token]);
  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (pedido) await confirmar?.(confirmadas);
    else await registrar(confirmadas);
  }
  if (!datos || !datos.items.length) return <div className="estado-vacio"><h1>No hay un pedido para revisar</h1><p>Prepara un carrito con al menos un artículo.</p><a className="boton" href="#/carrito">Ir al carrito</a></div>;
  const sobrePedido = datos.items.filter(item => item.sobrePedido);
  const vencido = Boolean(pedido?.estado === 'PENDIENTE' && pedido.venceEn && Date.parse(pedido.venceEn) <= Date.now());
  const puedeConfirmar = Boolean(pedido && pedido.estado === 'PENDIENTE' && confirmar && !vencido);
  return <>
    {!pedido && <a className="volver" href="#/carrito">Volver al carrito</a>}
    {pedido && <a className="volver" href="#/pedidos">Volver a pedidos</a>}
    <div className="titulo-pagina"><div><h1>{pedido ? 'Pedido registrado' : 'Revisar pedido'}</h1><p>{pedido ? `Pedido #${pedido.id} · ${new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(pedido.fechaCreacion))}` : 'Comprueba los datos antes de registrar el pedido.'}</p></div>{pedido && <span className="etiqueta">{pedido.estado === 'PENDIENTE' ? 'Pendiente' : pedido.estado}</span>}</div>
    {pedido && <div className="confirmacion-exito" role="status"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg><p>El pedido y sus detalles quedaron guardados. Puedes continuar con otro pedido.</p></div>}
    <div className="carrito-layout"><section aria-label="Detalle del pedido"><ul className="lineas-carrito revision">{datos.items.map(item => <li key={item.varianteId}><div className="linea-descripcion"><h2>{nombreArticulo(item.nombre)}</h2><p>Variante {item.tallaMedida} · {item.cantidad} {item.cantidad === 1 ? 'unidad' : 'unidades'} × {dinero(item.precioUnitario)}</p></div><strong>{dinero(item.subtotal)}</strong></li>)}</ul></section>
      <aside className="datos-pedido"><h2>{datos.cliente ? 'Cliente y total' : 'Pedido web'}</h2><dl className="datos-cliente">{datos.cliente ? <><div><dt>Cliente</dt><dd>{datos.cliente.nombre}</dd></div><div><dt>Teléfono</dt><dd>{datos.cliente.telefono}</dd></div></> : <div><dt>Identificación</dt><dd>Por número de pedido, sin datos de contacto.</dd></div>}{pedido?.venceEn && <div><dt>{pedido.estado === 'PENDIENTE' ? 'Confirmar antes de' : 'Plazo original'}</dt><dd>{new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(pedido.venceEn))}</dd></div>}</dl><div className="total"><span>Total</span><strong>{dinero(datos.total)}</strong></div><p className="nota">{pedido?.existenciasReservadas ? 'Las unidades se descontaron del inventario al registrar este pedido web.' : 'Este pedido no registra un pago ni descuenta existencias.'}</p>{vencido && <p className="error-linea" role="alert">El plazo terminó. El pedido está pendiente de eliminación automática.</p>}</aside>
    </div>
    {(!pedido || puedeConfirmar) && <form className="registro-pedido" onSubmit={e => { void enviar(e); }}>
      {sobrePedido.length > 0 && <fieldset><legend>Confirmación del proveedor</legend><p className="nota">Confirma únicamente las variantes cuya disponibilidad ya consultaste con el proveedor.</p>{sobrePedido.map(item => <label className="confirmacion-check" key={item.varianteId}><input type="checkbox" required disabled={registrando} checked={confirmadas.includes(item.varianteId)} onChange={e => setConfirmadas(actual => e.target.checked ? [...actual, item.varianteId] : actual.filter(id => id !== item.varianteId))} /><span>Disponibilidad confirmada: {nombreArticulo(item.nombre)}, variante {item.tallaMedida}.</span></label>)}</fieldset>}
      {pedido && <p className="nota">Confirmar acepta el pedido y su disponibilidad. El pago se registra por separado al concretar la venta.</p>}
      <div className="acciones-confirmacion"><button className="boton" type="submit" disabled={registrando}>{registrando ? (pedido ? 'Confirmando pedido…' : 'Registrando pedido…') : (pedido ? 'Confirmar pedido' : 'Registrar pedido pendiente')}</button>{!pedido && <a className="boton secundario" href="#/carrito">Revisar carrito</a>}</div>
    </form>}
    {pedido && ventaExistente && <p className="nota" role="status">Este pedido ya se registró como Venta #{ventaExistente.id}. <a href="#/gestion/reportes/ventas">Ver el historial de ventas.</a></p>}
    {pedido && <div className="acciones-confirmacion">{consultaVentaCompleta && !ventaExistente && !vencido && (pedido.estado === 'CONFIRMADO' || (pedido.origen === 'PUBLICO' && pedido.estado === 'PENDIENTE')) && <a className="boton" href={`#/gestion/ventas/pedido/${pedido.id}`}>{pedido.estado === 'PENDIENTE' ? 'Cobrar y registrar como venta' : 'Registrar venta'}</a>}<a className="boton secundario" href="#/pedidos">Volver a pedidos</a><a className="boton secundario" href="#/carrito">Preparar otro pedido</a></div>}
  </>;
}
