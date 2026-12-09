import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ArticuloCatalogo } from '../src/negocio/ControlCatalogo.js';
import type { PedidoDetalle } from '../src/negocio/ControlGeneracionPedido.js';
import type { VentaNueva, VentaRegistrada } from '../src/negocio/ControlVentas.js';
import { solicitar, mensajeError } from './api.js';
import { useFocoGestion } from './useFocoGestion.js';
import { Aviso, Cargando, dinero } from './componentes.js';
import { cargarCatalogoCompleto, cargarMaestros } from './cargarListados.js';
import type { RegistroMaestro } from '../src/negocio/ControlMaestros.js';
import { useBorradorOperacion } from './useBorradorOperacion.js';

const nuevaLinea = () => ({ varianteId: '', cantidad: '1', proveedorConfirmado: false });
const inicial = () => ({ items: [nuevaLinea()], metodoPago: 'EFECTIVO', referenciaPago: '', pagoConfirmado: false });
const fecha = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Hermosillo' });

interface VarianteVenta {
  id: number;
  nombre: string;
  tallaMedida: string;
  existencia: number;
  disponibleVenta: number;
  precio: number;
  sobrePedido: boolean;
}

export function InicioVentas() {
  return <section className="inicio-ventas">
    <div className="titulo-pagina"><div><h1>Ventas</h1><p>Elige cómo registrar la operación.</p></div></div>
    <ul className="lista-gestion opciones-venta">
      <li><div><strong>Venta directa</strong><p>Busca los artículos, registra el pago y descuenta las existencias.</p></div><a className="boton" href="#/gestion/ventas/directa">Registrar venta directa</a></li>
      <li><div><strong>Venta de un pedido</strong><p>Busca el pedido registrado y continúa desde su detalle.</p></div><a className="boton secundario" href="#/pedidos">Consultar pedidos</a></li>
      <li><div><strong>Historial y reporte</strong><p>Consulta las ventas registradas y descarga el reporte del periodo.</p></div><a className="boton secundario" href="#/gestion/reportes/ventas">Abrir historial</a></li>
    </ul>
  </section>;
}

export function PantallaVentas({ token, personalId, pedidoId }: { token: string; personalId: string; pedidoId?: number }) {
  const b = useBorradorOperacion(`gabostore-venta-${personalId}-${pedidoId ?? 'directa'}`, inicial);
  const d = b.datos;
  const [categorias, setCategorias] = useState<RegistroMaestro[]>([]);
  const [articulos, setArticulos] = useState<ArticuloCatalogo[]>([]);
  const [pedido, setPedido] = useState<PedidoDetalle | null>(null);
  const [recibo, setRecibo] = useState<VentaRegistrada | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [errorCarga, setErrorCarga] = useState('');
  const [busquedas, setBusquedas] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [paso, setPaso] = useState<'articulos' | 'pago'>('articulos');
  const pedidoInicializado = useRef<number | null>(null);
  const enCurso = useRef(false);
  const enfocar = useFocoGestion(error);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    setErrorCarga('');
    void Promise.all([
      cargarCatalogoCompleto(true, token),
      cargarMaestros('categorias', token),
      pedidoId ? solicitar<PedidoDetalle>(`personal/pedidos/${pedidoId}`, token) : Promise.resolve(null),
      pedidoId ? solicitar<VentaRegistrada | null>(`personal/ventas/pedido/${pedidoId}`, token) : Promise.resolve(null),
      b.registroId ? solicitar<VentaRegistrada>(`personal/ventas/${b.registroId}`, token) : Promise.resolve(null),
    ]).then(([catalogo, maestros, detallePedido, ventaPedido, ventaGuardada]) => {
      if (!vigente) return;
      setArticulos(catalogo);
      setCategorias(maestros);
      setPedido(detallePedido);
      if (ventaGuardada || ventaPedido) setRecibo(ventaGuardada ?? ventaPedido);
      if (detallePedido && pedidoInicializado.current !== detallePedido.id) {
        pedidoInicializado.current = detallePedido.id;
        const borradorVacio = d.items.length === 1 && d.items[0]?.varianteId === '';
        if (borradorVacio) {
          const lineasPedido = detallePedido.items.map(item => ({ varianteId: String(item.varianteId), cantidad: String(item.cantidad), proveedorConfirmado: false }));
          b.cambiar({ ...d, items: lineasPedido });
          setBusquedas(detallePedido.items.map(item => `${item.nombre} · ${item.tallaMedida}`));
        }
      }
      setError('');
    }).catch(causa => {
      if (vigente) setErrorCarga(mensajeError(causa));
    }).finally(() => {
      if (vigente) setCargando(false);
    });
    return () => { vigente = false; };
  }, [token, pedidoId, revision, b.registroId]);

  const variantes: VarianteVenta[] = articulos
    .filter(articulo => articulo.activo !== false && categorias.some(categoria => categoria.id === articulo.categoriaId && categoria.activo))
    .flatMap(articulo => articulo.variantes
      .filter(variante => variante.activo !== false)
      .map(variante => {
        const reservado = pedido?.existenciasReservadas
          ? pedido.items.find(item => item.varianteId === variante.id)?.cantidad ?? 0
          : 0;
        return {
          id: variante.id,
          nombre: articulo.nombre,
          tallaMedida: variante.tallaMedida,
          existencia: variante.existencia,
          disponibleVenta: variante.existencia + reservado,
          precio: Math.round(((articulo.precioBase ?? 0) + (variante.recargo ?? 0)) * 100) / 100,
          sobrePedido: articulo.sobrePedido,
        };
      }));

  const lineas = d.items.map(item => {
    const varianteId = Number(item.varianteId);
    const actual = variantes.find(variante => variante.id === varianteId);
    const original = pedido?.items.find(lineaPedido => lineaPedido.varianteId === varianteId);
    return {
      varianteId,
      cantidad: Number(item.cantidad),
      nombre: actual?.nombre ?? original?.nombre ?? 'Buscar artículo',
      tallaMedida: actual?.tallaMedida ?? original?.tallaMedida ?? '',
      precio: original?.precioUnitario ?? actual?.precio ?? 0,
    };
  });
  const totalCentavos = lineas.reduce((suma, linea) => suma + Math.round(linea.precio * 100) * (Number.isSafeInteger(linea.cantidad) ? Math.max(0, linea.cantidad) : 0), 0);
  const total = totalCentavos / 100;
  const pedidoVencido = Boolean(pedido?.origen === 'PUBLICO' && pedido.estado === 'PENDIENTE' && pedido.venceEn && new Date(pedido.venceEn).getTime() <= Date.now());
  const puedeRegistrarPedido = !pedidoId || Boolean(pedido && (pedido.estado === 'CONFIRMADO' || (pedido.origen === 'PUBLICO' && pedido.estado === 'PENDIENTE' && !pedidoVencido)));

  function cambiar(datos: typeof d) {
    b.cambiar(datos);
    setError('');
  }

  function cambiarLinea(indice: number, cambios: Partial<ReturnType<typeof nuevaLinea>>) {
    cambiar({ ...d, items: d.items.map((item, posicion) => posicion === indice ? { ...item, ...cambios } : item) });
  }

  function cambiarBusqueda(indice: number, valor: string) {
    setBusquedas(actual => d.items.map((_, posicion) => posicion === indice ? valor : actual[posicion] ?? ''));
    cambiarLinea(indice, { varianteId: '', proveedorConfirmado: false });
  }

  function continuarAlPago(evento: FormEvent) {
    evento.preventDefault();
    setError('');
    if (!d.items.length) {
      setError('Agrega al menos un artículo antes de continuar.');
      return;
    }
    const ids = new Set<number>();
    for (const item of d.items) {
      const id = Number(item.varianteId);
      const cantidad = Number(item.cantidad);
      const variante = variantes.find(opcion => opcion.id === id);
      if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(cantidad) || cantidad < 1 || !variante) {
        setError('Busca un artículo disponible y captura una cantidad entera positiva en cada renglón.');
        return;
      }
      if (ids.has(id)) {
        setError('No repitas la misma variante. Ajusta su cantidad en un solo renglón.');
        return;
      }
      ids.add(id);
      if (cantidad > variante.disponibleVenta) {
        setError(`${variante.nombre} · ${variante.tallaMedida} tiene ${variante.disponibleVenta} unidades disponibles para esta venta.`);
        return;
      }
      if (variante.sobrePedido && !item.proveedorConfirmado) {
        setError('Confirma con el proveedor la disponibilidad de cada artículo sobre pedido.');
        return;
      }
    }
    setPaso('pago');
    enfocar('#venta-pago h2');
  }

  async function registrar(evento: FormEvent) {
    evento.preventDefault();
    if (enCurso.current) return;
    if (!d.pagoConfirmado) {
      setError('Confirma que se recibió el pago completo.');
      return;
    }
    if (['TRANSFERENCIA', 'DEPOSITO'].includes(d.metodoPago) && !d.referenciaPago.trim()) {
      setError('Captura la referencia de la transferencia o el folio del depósito.');
      return;
    }
    enCurso.current = true;
    setOcupado(true);
    setError('');
    try {
      const datos: VentaNueva = {
        claveSolicitud: b.claveSolicitud,
        ...(pedidoId ? { pedidoId } : {}),
        items: d.items.map(item => ({ varianteId: Number(item.varianteId), cantidad: Number(item.cantidad) })),
        importePagado: total,
        metodoPago: d.metodoPago as VentaNueva['metodoPago'],
        referenciaPago: d.referenciaPago,
        confirmacionesProveedor: d.items.filter(item => item.proveedorConfirmado).map(item => Number(item.varianteId)),
      };
      const resultado = await solicitar<VentaRegistrada>('personal/ventas', token, 'POST', datos);
      setRecibo(resultado);
      b.marcarRegistrado(resultado.id);
      enfocar('#venta-recibo h2');
      setPaso('articulos');
      setRevision(actual => actual + 1);
    } catch (causa) {
      setError(mensajeError(causa));
    } finally {
      enCurso.current = false;
      setOcupado(false);
    }
  }

  function nuevaVenta() {
    b.limpiar();
    setBusquedas(['']);
    setRecibo(null);
    setPaso('articulos');
    setError('');
  }

  return <>
    <div className="titulo-pagina">
      <div><h1>{pedidoId ? `Registrar venta del pedido #${pedidoId}` : 'Registrar venta directa'}</h1>
        <p>{pedidoId ? 'Revisa los artículos y registra el pago del pedido.' : 'Busca los artículos, revisa el total y registra el pago.'}</p></div>
      {pedidoId ? <a className="boton secundario" href={`#/pedido/${pedidoId}`}>Volver al pedido</a>
        : !recibo && <a className="boton secundario" href="#/gestion/ventas">Volver a ventas</a>}
    </div>
    {b.aviso && <Aviso>{b.aviso}</Aviso>}
    {error && <Aviso error>{error} <button className="boton texto" disabled={ocupado || cargando} onClick={() => setRevision(actual => actual + 1)}>Actualizar catálogo y existencias</button></Aviso>}
    {!recibo && !cargando && !errorCarga && puedeRegistrarPedido && <ol className="pasos" aria-label="Pasos para registrar la venta">
      <li className={paso === 'articulos' ? 'paso-actual' : undefined} aria-current={paso === 'articulos' ? 'step' : undefined}>Artículos</li>
      <li className={paso === 'pago' ? 'paso-actual' : undefined} aria-current={paso === 'pago' ? 'step' : undefined}>Pago y revisión</li>
    </ol>}

    {recibo ? <section className="recibo-operacion" id="venta-recibo">
      <h2>Venta #{recibo.id} registrada</h2>
      <p>{fecha.format(new Date(recibo.fecha))} · {recibo.metodoPago}{recibo.referenciaPago ? ` · Referencia/folio: ${recibo.referenciaPago}` : ''}</p>
      {recibo.pedidoId && <p>Pedido asociado: <a href={`#/pedido/${recibo.pedidoId}`}>#{recibo.pedidoId}</a></p>}
      <ul className="lista-gestion">{recibo.items.map(item => <li key={item.varianteId}>
        <div><strong>{item.nombre}</strong><p>{item.tallaMedida} · {item.cantidad} unidades × {dinero(item.precioUnitario)}</p></div>
        <strong>{dinero(item.subtotal)}</strong>
      </li>)}</ul>
      <p className="total"><span>Total pagado</span><strong>{dinero(recibo.total)}</strong></p>
      <Aviso>{pedido?.existenciasReservadas ? 'Las unidades se descontaron al registrar el pedido web; esta venta consumió esa reserva sin descontarlas otra vez.' : 'Las unidades se descontaron al registrar la venta. El registro queda en el historial.'}</Aviso>
      {!pedidoId && <button className="boton" onClick={nuevaVenta}>Registrar otra venta directa</button>}
      {pedidoId && <a className="boton secundario" href="#/gestion/ventas">Volver a ventas</a>}
    </section> : cargando ? <Cargando/> : errorCarga ? <div className="error-lista"><Aviso error>{errorCarga}</Aviso><button className="boton secundario" disabled={cargando} onClick={() => setRevision(actual => actual + 1)}>Volver a intentar</button></div>
      : !puedeRegistrarPedido ? <div className="estado-vacio">
        <h2>{pedidoVencido ? 'El pedido web venció' : 'Se requiere un pedido confirmado'}</h2>
        <p>{pedidoVencido ? 'Este pedido ya no se puede registrar como venta.' : 'Revisa la disponibilidad y confirma primero este pedido.'}</p>
        {pedidoId && <a className="boton secundario" href={`#/pedido/${pedidoId}`}>Ver pedido</a>}
      </div>
      : <form className="formulario operacion-form" onSubmit={paso === 'articulos' ? continuarAlPago : registrar}>
        {paso === 'articulos' ? <fieldset disabled={ocupado}>
          <legend className="sr-only">Artículos de la venta</legend>
          <h2>{pedido ? `Artículos del pedido #${pedido.id}` : 'Artículos de la venta'}</h2>
          {pedido && <p className="nota">El pedido original conserva su detalle y sus precios. Puedes ajustar qué artículos se cobrarán.</p>}
          {pedido?.existenciasReservadas && <p className="nota">Las unidades de este pedido web ya están descontadas del inventario.</p>}
          {d.items.map((item, indice) => {
            const varianteId = Number(item.varianteId);
            const variante = variantes.find(actual => actual.id === varianteId);
            const original = pedido?.items.find(lineaPedido => lineaPedido.varianteId === varianteId);
            const consulta = busquedas[indice] ?? (variante ? `${variante.nombre} · ${variante.tallaMedida}` : '');
            const coincidencias = !item.varianteId && consulta.trim()
              ? variantes.filter(opcion => `${opcion.nombre} ${opcion.tallaMedida}`.toLocaleLowerCase('es-MX').includes(consulta.trim().toLocaleLowerCase('es-MX'))).slice(0, 8)
              : [];
            return <section className="linea-operacion" key={indice}>
              <div className="titulo-linea"><h3>Artículo {indice + 1}</h3><button type="button" className="boton texto" onClick={() => { setBusquedas(actual => actual.filter((_, posicion) => posicion !== indice)); cambiar({ ...d, items: d.items.filter((_, posicion) => posicion !== indice) }); }}>Quitar<span className="sr-only"> artículo {indice + 1}</span></button></div>
              <label className="buscador-venta">Buscar producto o variante
                <input type="search" autoComplete="off" aria-label={`Buscar producto o variante para el artículo ${indice + 1}`} placeholder="Nombre del producto o talla" value={consulta}
                  onChange={evento => cambiarBusqueda(indice, evento.target.value)}/>
              </label>
              {coincidencias.length > 0 && <ul className="resultados-buscador-venta" aria-label={`Resultados para artículo ${indice + 1}`}>
                {coincidencias.map(opcion => <li key={opcion.id}><button type="button" disabled={opcion.disponibleVenta < 1} onClick={() => {
                  const etiqueta = `${opcion.nombre} · ${opcion.tallaMedida}`;
                  setBusquedas(actual => d.items.map((_, posicion) => posicion === indice ? etiqueta : actual[posicion] ?? ''));
                  cambiarLinea(indice, { varianteId: String(opcion.id), proveedorConfirmado: false });
                }}>
                  <span><strong>{opcion.nombre} · {opcion.tallaMedida}</strong><small>{dinero(opcion.precio)} · {opcion.disponibleVenta} disponibles</small></span>
                  <span>{opcion.disponibleVenta > 0 ? 'Elegir' : 'Agotado'}</span>
                </button></li>)}
              </ul>}
              {!item.varianteId && consulta.trim() && coincidencias.length === 0 && <p className="nota">No hay productos que coincidan con la búsqueda.</p>}
              {item.varianteId && !variante && original && <p className="error-linea" role="status">{original.nombre} · {original.tallaMedida} ya no está disponible en el catálogo.</p>}
              <div className="campos-operacion">
                <label>Cantidad<input aria-label={`Cantidad de venta ${indice + 1}`} type="number" min="1" step="1" max={variante?.disponibleVenta ?? 2147483647} value={item.cantidad} required disabled={!variante} onChange={evento => cambiarLinea(indice, { cantidad: evento.target.value, proveedorConfirmado: false })}/></label>
                {variante && <p className="nota disponibilidad-venta">{dinero(original?.precioUnitario ?? variante.precio)} por unidad · {variante.disponibleVenta} disponibles</p>}
              </div>
              {variante?.sobrePedido && <label className="check-producto"><input type="checkbox" required checked={item.proveedorConfirmado} onChange={evento => cambiarLinea(indice, { proveedorConfirmado: evento.target.checked })}/>Disponibilidad confirmada con el proveedor</label>}
            </section>;
          })}
          <button type="button" className="boton secundario" disabled={d.items.length >= 100} onClick={() => { setBusquedas(actual => [...actual, '']); cambiar({ ...d, items: [...d.items, nuevaLinea()] }); }}>Añadir artículo</button>
          <button className="boton" disabled={ocupado || !d.items.length}>Continuar al pago</button>
        </fieldset> : <section className="revision-operacion" id="venta-pago" aria-labelledby="venta-pago-titulo">
          <h2 id="venta-pago-titulo">Pago y revisión</h2>
          <ul className="lista-gestion">{lineas.map((linea, indice) => <li key={`${linea.varianteId}-${indice}`}>
            <div><strong>{linea.nombre} · {linea.tallaMedida}</strong><p>{linea.cantidad} × {dinero(linea.precio)}</p></div><strong>{dinero(linea.cantidad * linea.precio)}</strong>
          </li>)}</ul>
          <p className="total"><span>Total a pagar</span><strong>{dinero(total)}</strong></p>
          <div className="campos-operacion">
            <label>Método de pago<select value={d.metodoPago} onChange={evento => cambiar({ ...d, metodoPago: evento.target.value, referenciaPago: '' })}>
              <option value="EFECTIVO">Efectivo</option><option value="TRANSFERENCIA">Transferencia</option><option value="DEPOSITO">Depósito</option><option value="OTRO">Otro</option>
            </select></label>
            {['TRANSFERENCIA', 'DEPOSITO'].includes(d.metodoPago) && <label>{d.metodoPago === 'DEPOSITO' ? 'Folio del depósito' : 'Referencia de transferencia'}<input required maxLength={200} value={d.referenciaPago} onChange={evento => cambiar({ ...d, referenciaPago: evento.target.value })}/></label>}
          </div>
          <label className="check-producto"><input type="checkbox" required checked={d.pagoConfirmado} onChange={evento => cambiar({ ...d, pagoConfirmado: evento.target.checked })}/>Confirmo que se recibió el pago completo</label>
          <Aviso>{pedido?.existenciasReservadas ? 'El inventario de este pedido ya se descontó. Registrar la venta no volverá a descontarlo.' : 'Al registrar la venta, las unidades se descontarán de las existencias.'}</Aviso>
          <div className="acciones-editor"><button type="button" className="boton secundario" disabled={ocupado} onClick={() => setPaso('articulos')}>Volver a artículos</button>
            <button type="submit" className="boton" disabled={ocupado || !d.pagoConfirmado}>{ocupado ? 'Registrando…' : pedidoId && pedido?.estado === 'PENDIENTE' ? 'Registrar pedido como venta' : 'Registrar venta'}</button></div>
        </section>}
      </form>}
  </>;
}
