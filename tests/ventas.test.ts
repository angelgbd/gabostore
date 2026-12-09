import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ControlVentas,type DatosVentas,type VentaNueva} from '../src/negocio/ControlVentas.js';
import type {FiltrosVentasConsulta} from '../src/negocio/FiltrosVentas.js';
test('venta rechaza precios manipulados, pago inválido, referencia vacía, variantes duplicadas y pedido con detalle enviado',async()=>{
 let llamadas=0;const datos:DatosVentas={listar:async()=>[],obtener:async()=>{throw new Error('No usado');},porPedido:async()=>null,registrar:async()=>{llamadas++;throw new Error('No debe escribir');}};
 const c=new ControlVentas(datos),base:VentaNueva={claveSolicitud:crypto.randomUUID(),items:[{varianteId:1,cantidad:1}],importePagado:100,metodoPago:'EFECTIVO',confirmacionesProveedor:[]};
 for(const d of [{...base,total:1},{...base,items:[]},{...base,pedidoId:1,items:[]},{...base,items:[...base.items,...base.items]},{...base,importePagado:-1},{...base,items:[{varianteId:1,cantidad:1,precioUnitario:1}]},{...base,metodoPago:'TRANSFERENCIA' as const},{...base,metodoPago:'DEPOSITO' as const}])await assert.rejects(c.registrar(d));
 assert.equal(llamadas,0);
});

test('venta desde pedido acepta renglones editados sin confiar precios del navegador',async()=>{
 let guardada:VentaNueva|undefined;
 const resultado={id:2,fecha:'2026-12-07T12:00:00Z',pedidoId:3,total:200,importePagado:200,metodoPago:'EFECTIVO',items:[]};
 const datos:DatosVentas={listar:async()=>[],obtener:async()=>resultado,porPedido:async()=>null,registrar:async d=>{guardada=d;return resultado;}};
 await new ControlVentas(datos).registrar({claveSolicitud:crypto.randomUUID(),pedidoId:3,items:[{varianteId:2,cantidad:2}],importePagado:200,metodoPago:'EFECTIVO',confirmacionesProveedor:[]});
 assert.equal(guardada?.pedidoId,3);assert.deepEqual(guardada?.items,[{varianteId:2,cantidad:2}]);
});

test('venta conserva y valida la referencia de pago de transferencia o depósito',async()=>{
 let guardada:VentaNueva|undefined;
 const resultado={id:1,fecha:'2026-12-07T12:00:00Z',pedidoId:null,total:100,importePagado:100,metodoPago:'DEPOSITO',referenciaPago:'DEP-1',items:[]};
 const datos:DatosVentas={listar:async()=>[],obtener:async()=>resultado,porPedido:async()=>null,registrar:async d=>{guardada=d;return resultado;}};
 const control=new ControlVentas(datos);
 await control.registrar({claveSolicitud:crypto.randomUUID(),items:[{varianteId:1,cantidad:1}],importePagado:100,metodoPago:'DEPOSITO',referenciaPago:' DEP-1 ',confirmacionesProveedor:[]});
 assert.equal(guardada?.referenciaPago,'DEP-1');
});

test('historial valida filtros y conserva la paginación después de aplicarlos',async()=>{
 let recibidos:FiltrosVentasConsulta|undefined;
 const datos:DatosVentas={listar:async(_desde,filtros)=>{recibidos=filtros;return Array.from({length:21},(_,i)=>({id:i+1,fecha:'2026-12-01T12:00:00Z',pedidoId:null,total:100}));},obtener:async()=>{throw new Error('No usado');},porPedido:async()=>null,registrar:async()=>{throw new Error('No usado');}};
 const control=new ControlVentas(datos);
 const pagina=await control.listar(0,{fechaDesde:'2026-12-01',fechaHasta:'2026-12-01',montoMinimo:50,producto:'Camisa',cantidad:2});
 assert.equal(pagina.registros.length,20);assert.equal(pagina.hayMas,true);
 assert.deepEqual(recibidos,{desdeUtc:'2026-12-01T07:00:00.000Z',hastaUtcExclusivo:'2026-12-02T07:00:00.000Z',montoMinimo:50,producto:'Camisa',cantidad:2});
 await assert.rejects(control.listar(0,{montoMinimo:200,montoMaximo:100}));
});
