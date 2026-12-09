import type {ClienteSupabase} from '../supabase.js';
import {comprobarError,requerido} from '../errors.js';
import type {VentaNueva,DatosVentas,VentaRegistrada,VentaResumen} from '../negocio/ControlVentas.js';
import type {DatosReporteVentas,VentaReporte} from '../negocio/ControlReporteVentas.js';
import {coincideDetalleVenta,type FiltrosVentasConsulta} from '../negocio/FiltrosVentas.js';
export class VentaRepository implements DatosVentas,DatosReporteVentas {
 constructor(private readonly db:ClienteSupabase){}
 async registrar(d:VentaNueva){const{data,error}=await this.db.rpc('registrar_venta',{p_clave:d.claveSolicitud,p_pedido_id:(d.pedidoId??null) as number,p_items:d.items,p_importe:d.importePagado,p_metodo:d.metodoPago,p_confirmaciones:d.confirmacionesProveedor,p_referencia_pago:d.referenciaPago??''});comprobarError(error);return this.obtener(requerido(data,'No se recuperó la venta. Reintenta la misma solicitud.'));}
 async listar(desde:number,filtros:FiltrosVentasConsulta={}):Promise<VentaResumen[]>{
  if(filtros.producto||filtros.cantidad!==undefined){
   const todas:VentaResumen[]=[];const tamanoPagina=1000;
   for(let inicio=0;;inicio+=tamanoPagina){
    let consulta=this.db.from('ventas').select('id,fecha,pedido_id,total,metodo_pago,detalle_venta(nombre,cantidad)').order('fecha',{ascending:false}).order('id',{ascending:false}).range(inicio,inicio+tamanoPagina-1);
    if(filtros.desdeUtc)consulta=consulta.gte('fecha',filtros.desdeUtc);
    if(filtros.hastaUtcExclusivo)consulta=consulta.lt('fecha',filtros.hastaUtcExclusivo);
    if(filtros.montoMinimo!==undefined)consulta=consulta.gte('total',filtros.montoMinimo);
    if(filtros.montoMaximo!==undefined)consulta=consulta.lte('total',filtros.montoMaximo);
    const{data,error}=await consulta;comprobarError(error);const pagina=data??[];
    todas.push(...pagina.filter(r=>coincideDetalleVenta(r.detalle_venta,filtros)).map(r=>({id:r.id,fecha:r.fecha,pedidoId:r.pedido_id,total:Number(r.total),metodoPago:r.metodo_pago,unidades:r.detalle_venta.reduce((suma,i)=>suma+i.cantidad,0),productos:[...new Set(r.detalle_venta.map(i=>i.nombre))]})));
    if(pagina.length<tamanoPagina)break;
   }
   return todas.slice(desde,desde+21);
  }
  let consulta=this.db.from('ventas').select('id,fecha,pedido_id,total,metodo_pago').order('fecha',{ascending:false}).order('id',{ascending:false}).range(desde,desde+20);
  if(filtros.desdeUtc)consulta=consulta.gte('fecha',filtros.desdeUtc);
  if(filtros.hastaUtcExclusivo)consulta=consulta.lt('fecha',filtros.hastaUtcExclusivo);
  if(filtros.montoMinimo!==undefined)consulta=consulta.gte('total',filtros.montoMinimo);
  if(filtros.montoMaximo!==undefined)consulta=consulta.lte('total',filtros.montoMaximo);
  const{data,error}=await consulta;comprobarError(error);
  return(data??[]).map(r=>({id:r.id,fecha:r.fecha,pedidoId:r.pedido_id,total:Number(r.total),metodoPago:r.metodo_pago}));
 }
 async consultarPeriodo(desdeUtc:string,hastaUtcExclusivo:string,filtros:Pick<FiltrosVentasConsulta,'montoMinimo'|'montoMaximo'|'producto'|'cantidad'>={}):Promise<VentaReporte[]>{
  const registros:VentaReporte[]=[];const tamanoPagina=1000;
  for(let desde=0;;desde+=tamanoPagina){
   const{data,error}=await this.db.from('ventas').select('id,fecha,pedido_id,total,metodo_pago,referencia_pago,detalle_venta(nombre,talla_medida,cantidad,precio_unitario,subtotal)').gte('fecha',desdeUtc).lt('fecha',hastaUtcExclusivo).order('fecha',{ascending:false}).order('id',{ascending:false}).range(desde,desde+tamanoPagina-1);
   comprobarError(error);
   const pagina=data??[];
   registros.push(...pagina.filter(r=>coincideDetalleVenta(r.detalle_venta,filtros)).map(r=>({id:r.id,fecha:r.fecha,pedidoId:r.pedido_id,metodoPago:r.metodo_pago,referenciaPago:r.referencia_pago,unidades:r.detalle_venta.reduce((suma,item)=>suma+item.cantidad,0),total:Number(r.total),items:r.detalle_venta.map(item=>({nombre:item.nombre,tallaMedida:item.talla_medida,cantidad:item.cantidad,precioUnitario:Number(item.precio_unitario),subtotal:Number(item.subtotal)}))})));
   if(pagina.length<tamanoPagina)break;
  }
  return registros;
 }
 async porPedido(id:number){const{data,error}=await this.db.from('ventas').select('id').eq('pedido_id',id).maybeSingle();comprobarError(error);return data?this.obtener(data.id):null;}
 async obtener(id:number):Promise<VentaRegistrada>{const{data,error}=await this.db.from('ventas').select('*,detalle_venta(*)').eq('id',id).single();comprobarError(error);const r=requerido(data,'Venta no encontrada.');return{id:r.id,fecha:r.fecha,pedidoId:r.pedido_id,total:Number(r.total),importePagado:Number(r.importe_pagado),metodoPago:r.metodo_pago,referenciaPago:r.referencia_pago,items:r.detalle_venta.map(i=>({varianteId:i.variante_id,articuloId:i.articulo_id,nombre:i.nombre,tallaMedida:i.talla_medida,cantidad:i.cantidad,precioUnitario:Number(i.precio_unitario),subtotal:Number(i.subtotal)}))};}
}
