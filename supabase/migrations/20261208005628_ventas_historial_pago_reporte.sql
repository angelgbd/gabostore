begin;

alter table public.ventas drop constraint if exists ventas_metodo_pago_check;
alter table public.ventas add constraint ventas_metodo_pago_check check(metodo_pago in('EFECTIVO','TRANSFERENCIA','DEPOSITO','OTRO'));
alter table public.ventas add column referencia_pago text not null default '' check(length(referencia_pago)<=200);

drop function if exists public.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[]);
drop function if exists private.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[]);

create function private.registrar_venta(p_clave uuid,p_pedido_id bigint,p_items jsonb,p_importe numeric,p_metodo text,p_confirmaciones bigint[],p_referencia text) returns bigint
language plpgsql security definer set search_path='' as $$
declare anterior public.ventas%rowtype;pedido public.pedidos%rowtype;solicitud jsonb;lineas jsonb;i jsonb;v public.variantes%rowtype;a public.articulos%rowtype;
 cantidad integer;precio numeric;v_total numeric:=0;venta bigint;referencia text:=btrim(coalesce(p_referencia,''));
begin
 if not public.es_personal() then raise exception 'Acceso de personal requerido.' using errcode='42501';end if;
 if p_clave is null or p_importe is null or p_importe<0 or p_importe<>round(p_importe,2) or p_metodo not in('EFECTIVO','TRANSFERENCIA','DEPOSITO','OTRO')
 or p_referencia is null or length(p_referencia)>200 or (p_metodo in('TRANSFERENCIA','DEPOSITO') and referencia='')
 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>100 then raise exception 'Datos de venta inválidos. Verifica el pago y su referencia o folio.' using errcode='22023';end if;
 solicitud:=jsonb_build_object('pedidoId',p_pedido_id,'items',p_items,'importePagado',p_importe,'metodoPago',p_metodo,'referenciaPago',referencia,'confirmacionesProveedor',coalesce(p_confirmaciones,'{}'::bigint[]));
 perform pg_advisory_xact_lock(hashtextextended(p_clave::text,2804));
 select * into anterior from public.ventas where clave=p_clave;
 if found then
  if anterior.creado_por<>auth.uid() then raise exception 'Solicitud no accesible.' using errcode='42501';end if;
  if anterior.solicitud is distinct from solicitud then raise exception 'Esta solicitud ya fue registrada con otro contenido.' using errcode='55000';end if;return anterior.id;
 end if;
 if p_pedido_id is not null then
  select * into pedido from public.pedidos where id=p_pedido_id for update;
  if not found or pedido.estado<>'CONFIRMADO' then raise exception 'Selecciona un pedido confirmado antes de registrar su venta.' using errcode='22023';end if;
  if exists(select 1 from public.ventas where pedido_id=p_pedido_id) then raise exception 'El pedido ya tiene una venta registrada.' using errcode='55000';end if;
  lineas:=p_items;
 else
  lineas:=p_items;
 end if;
 perform pg_advisory_xact_lock(2802001);
 if exists(select 1 from jsonb_array_elements(lineas) x where jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'varianteId') is distinct from 'number'
 or (coalesce(x->>'varianteId',''))!~'^[1-9][0-9]*$' or jsonb_typeof(x->'cantidad') is distinct from 'number' or (coalesce(x->>'cantidad',''))!~'^[1-9][0-9]*$' or (x->>'cantidad')::numeric>2147483647) then raise exception 'Detalle de venta inválido.' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(lineas) x,jsonb_object_keys(x) k where k not in('varianteId','cantidad')) then raise exception 'Envía únicamente variante y cantidad; el servidor obtiene los precios.' using errcode='22023';end if;
 if (select count(distinct (x->>'varianteId')::bigint) from jsonb_array_elements(lineas) x)<>jsonb_array_length(lineas) then raise exception 'Una variante no puede repetirse.' using errcode='22023';end if;
 perform v2.id from public.variantes v2 join jsonb_array_elements(lineas) x on v2.id=(x->>'varianteId')::bigint order by v2.id for update of v2;
 for i in select value from jsonb_array_elements(lineas) loop
  select * into v from public.variantes where id=(i->>'varianteId')::bigint and activo for update;
  if not found then raise exception 'Una variante está inactiva o no existe.' using errcode='22023';end if;
  select a2.* into a from public.articulos a2 join public.categorias c on c.id=a2.categoria_id and c.activo where a2.id=v.articulo_id and a2.activo for share of a2;
  if not found then raise exception 'Un artículo o categoría está inactivo.' using errcode='22023';end if;
  cantidad:=(i->>'cantidad')::integer;
  if p_pedido_id is not null then
   select ip.precio_unitario into precio from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=v.id;
   if not found then precio:=a.precio_base+v.recargo;end if;
  else precio:=a.precio_base+v.recargo;end if;
  if cantidad>v.existencia then raise exception 'No hay existencias suficientes para concretar la venta.' using errcode='22023';end if;
  if a.sobre_pedido and not(v.id=any(coalesce(p_confirmaciones,'{}'::bigint[])))
   and (p_pedido_id is null or not exists(select 1 from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=v.id)) then
   raise exception 'Confirma la disponibilidad del proveedor para los artículos sobre pedido.' using errcode='22023';
  end if;
  v_total:=v_total+cantidad*precio;
 end loop;
 if v_total>999999999999.99 then raise exception 'El total supera el importe permitido.' using errcode='22023';end if;
 if p_importe<>v_total then raise exception 'El pago completo debe coincidir con el total vigente de % MXN. Actualiza los precios y revisa el importe.',v_total using errcode='22023';end if;
 insert into public.ventas(clave,pedido_id,creado_por,metodo_pago,referencia_pago,total,importe_pagado,solicitud) values(p_clave,p_pedido_id,auth.uid(),p_metodo,referencia,v_total,p_importe,solicitud) returning id into venta;
 insert into public.detalle_venta(venta_id,variante_id,articulo_id,nombre,talla_medida,cantidad,precio_unitario)
 select venta,v2.id,a2.id,a2.nombre,v2.talla_medida,(x->>'cantidad')::integer,
  case when p_pedido_id is not null then coalesce((select ip.precio_unitario from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=v2.id),a2.precio_base+v2.recargo) else a2.precio_base+v2.recargo end
 from jsonb_array_elements(lineas) x join public.variantes v2 on v2.id=(x->>'varianteId')::bigint join public.articulos a2 on a2.id=v2.articulo_id;
 update public.variantes v2 set existencia=v2.existencia-(x->>'cantidad')::integer from jsonb_array_elements(lineas) x where v2.id=(x->>'varianteId')::bigint;
 insert into private.auditoria(actor,operacion,entidad,entidad_id) values(auth.uid(),'REGISTRAR','VENTA',venta::text);
 return venta;
end;$$;
revoke all on function private.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[],text) from public,anon,authenticated,service_role;

create function private.registrar_venta(p_clave uuid,p_pedido_id bigint,p_items jsonb,p_importe numeric,p_metodo text,p_confirmaciones bigint[] default '{}'::bigint[]) returns bigint
language sql security invoker set search_path='' as $$select private.registrar_venta(p_clave,p_pedido_id,p_items,p_importe,p_metodo,p_confirmaciones,'');$$;
revoke all on function private.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[]) from public,anon,authenticated,service_role;

create function public.registrar_venta(p_clave uuid,p_pedido_id bigint,p_items jsonb,p_importe numeric,p_metodo text,p_confirmaciones bigint[],p_referencia_pago text) returns bigint
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(cardinality(p_confirmaciones),0)>100 or exists(select 1 from unnest(coalesce(p_confirmaciones,'{}'::bigint[])) as confirmacion(id) where id is null) then raise exception 'Las confirmaciones del proveedor son inválidas.' using errcode='22023';end if;
 return private.registrar_venta(p_clave,p_pedido_id,p_items,p_importe,p_metodo,p_confirmaciones,p_referencia_pago);
end;$$;
create function public.registrar_venta(p_clave uuid,p_pedido_id bigint,p_items jsonb,p_importe numeric,p_metodo text,p_confirmaciones bigint[] default '{}'::bigint[]) returns bigint
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(cardinality(p_confirmaciones),0)>100 or exists(select 1 from unnest(coalesce(p_confirmaciones,'{}'::bigint[])) as confirmacion(id) where id is null) then raise exception 'Las confirmaciones del proveedor son inválidas.' using errcode='22023';end if;
 return private.registrar_venta(p_clave,p_pedido_id,p_items,p_importe,p_metodo,p_confirmaciones,'');
end;$$;
revoke all on function public.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[],text),public.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[]) from public,anon,authenticated,service_role;
grant execute on function public.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[],text),public.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[]) to authenticated;

notify pgrst,'reload schema';
commit;
