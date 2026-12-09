import {ErrorNegocio} from './ErrorNegocio.js';
import {claveValida} from './ControlCompras.js';
import {identificador,entero} from '../validation.js';
import { validarFiltrosVentas, type FiltrosVentas, type FiltrosVentasConsulta } from './FiltrosVentas.js';
export interface VentaNueva {claveSolicitud:string;pedidoId?:number;items:{varianteId:number;cantidad:number}[];importePagado:number;metodoPago:'EFECTIVO'|'TRANSFERENCIA'|'DEPOSITO'|'OTRO';referenciaPago?:string;confirmacionesProveedor:number[]}
export interface VentaResumen {id:number;fecha:string;pedidoId:number|null;total:number;metodoPago?:string;unidades?:number;productos?:string[]}
export interface VentaRegistrada extends VentaResumen {importePagado:number;metodoPago:string;referenciaPago?:string;items:{varianteId:number;articuloId:number;nombre:string;tallaMedida:string;cantidad:number;precioUnitario:number;subtotal:number}[]}
export interface DatosVentas {registrar(d:VentaNueva):Promise<VentaRegistrada>;listar(desde:number,filtros?:FiltrosVentasConsulta):Promise<VentaResumen[]>;obtener(id:number):Promise<VentaRegistrada>;porPedido(id:number):Promise<VentaRegistrada|null>}
export class ControlVentas {
 constructor(private readonly datos:DatosVentas){}
 async listar(desde=0,filtros:FiltrosVentas={}){entero(desde,0,'Página');const consulta=validarFiltrosVentas(filtros);const r=await this.datos.listar(desde,consulta);return{registros:r.slice(0,20),desde,hayMas:r.length>20};}
 obtener(id:number){identificador(id);return this.datos.obtener(id);}
 porPedido(id:number){identificador(id);return this.datos.porPedido(id);}
 async registrar(d:VentaNueva){
  if(Object.keys(d).some(k=>!['claveSolicitud','pedidoId','items','importePagado','metodoPago','referenciaPago','confirmacionesProveedor'].includes(k)))throw new ErrorNegocio('Envía únicamente los datos de registro de venta.');
  claveValida(d.claveSolicitud);if(d.pedidoId!==undefined)identificador(d.pedidoId);
  if(typeof d.importePagado!=='number'||!Number.isFinite(d.importePagado)||d.importePagado<0||d.importePagado>999999999999.99||Math.abs(d.importePagado*100-Math.round(d.importePagado*100))>.001||!['EFECTIVO','TRANSFERENCIA','DEPOSITO','OTRO'].includes(d.metodoPago))throw new ErrorNegocio('Revisa el importe pagado y el método de pago.');
  if(d.referenciaPago!==undefined&&(typeof d.referenciaPago!=='string'||d.referenciaPago.length>200))throw new ErrorNegocio('La referencia o el folio debe tener como máximo 200 caracteres.');
  const referenciaPago=d.referenciaPago?.trim()??'';
  if(['TRANSFERENCIA','DEPOSITO'].includes(d.metodoPago)&&!referenciaPago)throw new ErrorNegocio('Captura la referencia de la transferencia o el folio del depósito.');
  if(!Array.isArray(d.items)||!d.items.length||d.items.length>100)throw new ErrorNegocio('Agrega al menos un artículo para registrar la venta.');
  const usados=new Set<number>();for(const i of d.items){if(!i||typeof i!=='object'||Object.keys(i).some(k=>!['varianteId','cantidad'].includes(k)))throw new ErrorNegocio('El servidor obtiene los precios de la venta.');identificador(i.varianteId);entero(i.cantidad,1,'Cantidad');if(usados.has(i.varianteId))throw new ErrorNegocio('No repitas variantes en la venta.');usados.add(i.varianteId);}
  if(!Array.isArray(d.confirmacionesProveedor)||d.confirmacionesProveedor.length>100)throw new ErrorNegocio('Confirmaciones del proveedor inválidas.');d.confirmacionesProveedor.forEach(v=>identificador(v));
  return this.datos.registrar({ ...d, referenciaPago });
 }
}
