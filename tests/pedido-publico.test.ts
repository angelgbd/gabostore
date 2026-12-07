import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../src/database.types.js';
import { crearServidor } from '../src/servidor/aplicacion.js';
import { ControlPedidoPublico } from '../src/negocio/ControlPedidoPublico.js';
import { nuevoIntento, restaurarIntento } from '../web/registroSolicitud.js';

const clave = '00000000-0000-4000-8000-000000000001';
const linea = { articuloId: 1, varianteId: 2, cantidad: 2, nombre: 'Camisa', categoria: 'Ropa', tallaMedida: 'M', fotografia: '',
  precioUnitario: 100, existencia: 3, sobrePedido: false, problema: '' };
const registro = { id: 20, estado: 'PENDIENTE' as const, fechaCreacion: '2026-10-26T12:00:00Z', venceEn: '2026-10-31T12:00:00Z', items: [linea] };

test('control público valida selección y genera mensaje del recibo del servidor sin datos de contacto', async () => {
  const entradas: unknown[] = [];
  const control = new ControlPedidoPublico({ registrarPublico: async s => { entradas.push(s); return registro; } });
  for (const s of [{claveSolicitud:'incorrecta',items:[{varianteId:2,cantidad:1}]},{claveSolicitud:clave,items:[]},
    {claveSolicitud:clave,items:[{varianteId:2,cantidad:0}]},{claveSolicitud:clave,items:[{varianteId:2,cantidad:1},{varianteId:2,cantidad:1}]}]) await assert.rejects(control.registrar(s));
  assert.equal(entradas.length,0);
  const r=await control.registrar({claveSolicitud:clave,items:[{varianteId:2,cantidad:2}]});
  assert.match(r.mensaje,/Pedido #20/); assert.match(r.mensaje,/200\.00/); assert.doesNotMatch(r.mensaje,/Correo:/); assert.equal('items' in r,false);
  const especial = new ControlPedidoPublico({registrarPublico: async()=>({...registro,items:[{...linea,precioUnitario:null,sobrePedido:true}]})});
  await assert.rejects(especial.registrar({claveSolicitud:clave,items:[{varianteId:2,cantidad:2}]}),/deben consultarse con el personal/);
});

test('recarga conserva clave y recibo; cambiar artículos genera una nueva solicitud', () => {
  const items=[{articuloId:1,varianteId:2,cantidad:2}]; const intento=nuevoIntento(items);
  assert.equal(restaurarIntento(JSON.stringify(intento),items).claveSolicitud,intento.claveSolicitud);
  assert.notEqual(restaurarIntento(JSON.stringify(intento),[{...items[0]!,cantidad:3}]).claveSolicitud,intento.claveSolicitud);
  assert.equal(restaurarIntento('{roto',items).registro,null);
});

async function conServidor(ejecutar:(base:string,entradas:unknown[])=>Promise<void>, configurado=true,
  simulacion?:'08006'|'fetch-failed'|'guardar-08006'|'catalogo-vacio') {
  const entradas: unknown[]=[];
  const cliente = () => createClient<Database>('https://prueba.supabase.co','sb_secret_solo_servidor',{
    auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(entrada,opciones)=>{
      const url=new URL(String(entrada));
      if(url.pathname.endsWith('/rpc/obtener_catalogo')) {
        if(simulacion==='08006') return Response.json({code:'08006',message:'connection failure',details:'host=private.example'}, {status:503});
        if(simulacion==='fetch-failed') throw new TypeError('fetch failed');
        if(simulacion==='catalogo-vacio') return Response.json([]);
      }
      if(url.pathname.endsWith('/rpc/registrar_pedido_publico')) {
        if(simulacion==='guardar-08006') return Response.json({code:'08006',message:'connection failure',details:'host=private.example'}, {status:503});
        entradas.push(JSON.parse(String(opciones?.body)));return Response.json(registro);
      }
      throw new Error('Petición inesperada: '+url.pathname);
    }},
  });
  const servidor=crearServidor({url:'https://prueba.supabase.co',clavePublica:'sb_publishable_prueba',carpetaWeb:'web-dist',
    conectar:cliente,...(configurado?{whatsappNumero:'526621234567',conectarServidor:cliente}:{})});
  await new Promise<void>(r=>servidor.listen(0,'127.0.0.1',r)); const dir=servidor.address(); assert.ok(dir&&typeof dir==='object');
  try {await ejecutar(`http://127.0.0.1:${dir.port}/api/`,entradas);}finally{await new Promise<void>(r=>servidor.close(()=>r()));}
}
const enviar=(base:string,datos:unknown,headers:Record<string,string>={})=>fetch(base+'pedidos/publicos',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(datos)});

test('API pública solo acepta clave y cantidades; no expone consultas privadas ni claves del servidor',async()=>conServidor(async(base,entradas)=>{
  const datos={claveSolicitud:clave,items:[{varianteId:2,cantidad:2}]};
  assert.equal((await enviar(base,{...datos,precio:0})).status,400);
  assert.equal((await enviar(base,{...datos,items:[{varianteId:2,cantidad:2,precioUnitario:0}]})).status,400);
  assert.equal((await enviar(base,datos,{Origin:'https://otro.example'})).status,403);
  assert.equal(entradas.length,0);
  const r=await enviar(base,datos); assert.equal(r.status,201); const texto=await r.text(); assert.match(texto,/Pedido #20/); assert.doesNotMatch(texto,/sb_secret/);
  assert.deepEqual(entradas,[{p_clave:clave,p_items:[{variante_id:2,cantidad:2}]}]);
  assert.equal((await fetch(base+'pedidos/publicos/20')).status,404);
  assert.equal((await fetch(base+'personal/pedidos/20')).status,401);
  assert.doesNotMatch(await (await fetch(base+'config')).text(),/sb_secret/);
}));
test('sin configuración no registra; la API limita intentos por dirección',async()=>{
  await conServidor(async(base,entradas)=>{assert.equal((await enviar(base,{})).status,503);assert.equal(entradas.length,0);},false);
  await conServidor(async(base,entradas)=>{
    for(let i=0;i<10;i++) assert.equal((await enviar(base,{})).status,400);
    assert.equal((await enviar(base,{})).status,429);assert.equal(entradas.length,0);
  });

test('catálogo con error 08006 devuelve un aviso claro sin detalles técnicos',async()=>conServidor(async(base)=>{
  const respuesta=await fetch(base+'catalogo');const datos=await respuesta.json() as {error:string};
  assert.equal(respuesta.status,503);assert.match(datos.error,/catálogo no está disponible temporalmente/i);
  assert.doesNotMatch(datos.error,/08006|connection failure|private\.example/i);
},true,'08006'));

test('catálogo con fallo de red fetch failed devuelve un aviso claro',async()=>conServidor(async(base)=>{
  const respuesta=await fetch(base+'catalogo');const datos=await respuesta.json() as {error:string};
  assert.equal(respuesta.status,503);assert.match(datos.error,/catálogo no está disponible temporalmente/i);
  assert.doesNotMatch(datos.error,/fetch failed|private\.example/i);
},true,'fetch-failed'));

test('fallo de base de datos al guardar devuelve aviso amigable sin registro confirmado',async()=>conServidor(async(base,entradas)=>{
  const respuesta=await enviar(base,{claveSolicitud:clave,items:[{varianteId:2,cantidad:1}]});
  const datos=await respuesta.json() as {error:string};
  assert.equal(respuesta.status,503);assert.match(datos.error,/no fue posible conectar/i);
  assert.doesNotMatch(datos.error,/08006|connection failure|private\.example/i);assert.equal(entradas.length,0);
},true,'guardar-08006'));

test('catálogo vacío simulado devuelve una lista vacía',async()=>conServidor(async(base)=>{
  const respuesta=await fetch(base+'catalogo');
  assert.equal(respuesta.status,200);assert.deepEqual(await respuesta.json(),[]);
},true,'catalogo-vacio'));
});
