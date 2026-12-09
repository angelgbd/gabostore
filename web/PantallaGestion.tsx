import type {Personal} from './useSesion.js';
import {PantallaUsuarios} from './PantallaUsuarios.js';
import {PantallaMaestro} from './PantallaMaestro.js';
import {PantallaCompras} from './PantallaCompras.js';
import {InicioVentas, PantallaVentas} from './PantallaVentas.js';
import {PantallaReporteVentas} from './PantallaReporteVentas.js';
import './gestion.css';

export function PantallaGestion({ruta,token,personal}:{ruta:string;token:string;personal:Personal}) {
  const maestro=ruta==='/gestion/categorias'?'categorias':ruta==='/gestion/proveedores'?'proveedores':null;
  const pedidoId=ruta.match(/^\/gestion\/ventas\/pedido\/(\d+)$/)?.[1];
  const ventaDirecta=ruta==='/gestion/ventas/directa';
  return <>
    <a className="volver" href="#/">Volver al catálogo</a>
    <nav className="gestion-enlaces" aria-label="Gestión del negocio">
      {personal.rol==='ADMIN'&&<>{[['usuarios','Usuarios'],['categorias','Categorías'],['proveedores','Proveedores']].map(([r,n])=><a key={r} href={`#/gestion/${r}`} aria-current={ruta===`/gestion/${r}`?'page':undefined}>{n}</a>)}</>}
      <a href="#/gestion/compras" aria-current={ruta==='/gestion/compras'?'page':undefined}>Compras</a>
      <a href="#/gestion/ventas" aria-current={ruta.startsWith('/gestion/ventas')?'page':undefined}>Ventas</a>
      <a href="#/gestion/reportes/ventas" aria-current={ruta==='/gestion/reportes/ventas'?'page':undefined}>Historial y reporte de ventas</a>
    </nav>
    {ruta==='/gestion/reportes/ventas' ? <PantallaReporteVentas token={token}/>
      : pedidoId ? <PantallaVentas key={ruta} token={token} personalId={personal.id} pedidoId={Number(pedidoId)}/>
      : ventaDirecta ? <PantallaVentas key={ruta} token={token} personalId={personal.id}/>
      : ruta==='/gestion/ventas' ? <InicioVentas/>
      : ruta==='/gestion/compras' ? <PantallaCompras token={token} personalId={personal.id}/>
      : personal.rol==='ADMIN' ? (maestro ? <PantallaMaestro key={ruta} token={token} tipo={maestro}/> : <PantallaUsuarios token={token} propioId={personal.id}/>)
      : <div className="estado-vacio"><h1>Gestión del negocio</h1><p>Selecciona Compras para registrar mercancía recibida. La administración de cuentas requiere el rol de administrador.</p></div>}
  </>;
}
