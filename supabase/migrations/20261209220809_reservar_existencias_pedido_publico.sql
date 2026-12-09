begin;

-- Registra qué pedidos web ya descontaron físicamente sus unidades.
alter table public.pedidos
  add column if not exists existencias_reservadas boolean not null default false;
alter table public.pedidos drop constraint if exists pedidos_existencias_reservadas_origen_check;
alter table public.pedidos add constraint pedidos_existencias_reservadas_origen_check
  check (not existencias_reservadas or origen='PUBLICO');

-- La petición web bloquea las variantes para actualizar el stock sin carreras.
create or replace function private.registrar_pedido_publico(p_clave uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_items jsonb; v_guardados jsonb; v_pedido public.pedidos%rowtype;
  v_carrito bigint; v_id bigint; v_fecha timestamptz; v_resumen jsonb; v_faltante record;
  v_actualizadas integer;
begin
  if coalesce(current_setting('role',true),'') <> 'service_role' then
    raise exception 'Solo el backend puede registrar pedidos públicos.' using errcode='42501';
  end if;
  if p_clave is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'La solicitud no es válida.' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Agrega entre 1 y 100 variantes.' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_items) i where jsonb_typeof(i) is distinct from 'object'
    or (i - 'variante_id' - 'cantidad') <> '{}'::jsonb
    or jsonb_typeof(i->'variante_id') is distinct from 'number' or (i->>'variante_id') !~ '^[0-9]+$'
    or jsonb_typeof(i->'cantidad') is distinct from 'number' or (i->>'cantidad') !~ '^[0-9]+$') then
    raise exception 'Envía únicamente variantes y cantidades enteras.' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_items) i where (i->>'variante_id')::numeric not between 1 and 9007199254740991
    or (i->>'cantidad')::numeric not between 1 and 2147483647)
    or exists(select 1 from jsonb_to_recordset(p_items) as i(variante_id bigint) group by variante_id having count(*)>1) then
    raise exception 'Las variantes y cantidades deben ser válidas y no repetirse.' using errcode='22023';
  end if;
  select jsonb_agg(jsonb_build_object('variante_id',i.variante_id,'cantidad',i.cantidad) order by i.variante_id)
    into v_items from jsonb_to_recordset(p_items) as i(variante_id bigint,cantidad integer);
  perform pg_advisory_xact_lock(hashtextextended(p_clave::text,0));
  select * into v_pedido from public.pedidos where clave_solicitud=p_clave for update;
  if found then
    select jsonb_agg(jsonb_build_object('variante_id',variante_id,'cantidad',cantidad) order by variante_id)
      into v_guardados from public.items_pedido where pedido_id=v_pedido.id;
    if v_guardados is distinct from v_items then raise exception 'Esta solicitud ya tiene otro contenido.' using errcode='55000'; end if;
    if v_pedido.estado='PENDIENTE' and v_pedido.vence_en<=clock_timestamp() then raise exception 'El pedido venció. Prepara una nueva solicitud.' using errcode='55000'; end if;
    return jsonb_build_object('id',v_pedido.id,'estado',v_pedido.estado,'fechaCreacion',v_pedido.fecha_creacion,'venceEn',v_pedido.vence_en,'items',v_pedido.resumen_publico);
  end if;
  -- Mantiene estable la ficha y serializa solicitudes concurrentes por variante.
  perform a.id from public.articulos a join public.variantes v on v.articulo_id=a.id
    join jsonb_to_recordset(v_items) as i(variante_id bigint,cantidad integer) on i.variante_id=v.id
    order by a.id for share of a;
  perform v.id from public.variantes v join jsonb_to_recordset(v_items) as i(variante_id bigint,cantidad integer) on i.variante_id=v.id
    order by v.id for update of v;
  if (select count(*) from public.variantes v join jsonb_to_recordset(v_items) as i(variante_id bigint) on i.variante_id=v.id) <> jsonb_array_length(v_items) then
    raise exception 'Una variante ya no está disponible.' using errcode='P0002';
  end if;
  if exists(select 1 from public.variantes v join public.articulos a on a.id=v.articulo_id
    join jsonb_to_recordset(v_items) as i(variante_id bigint) on i.variante_id=v.id where a.sobre_pedido) then
    raise exception 'Los artículos sobre pedido deben consultarse con el personal de GaboStore.' using errcode='22023';
  end if;
  select a.nombre, v.talla_medida, v.existencia, i.cantidad into v_faltante
    from public.variantes v join public.articulos a on a.id=v.articulo_id
    join public.categorias c on c.id=a.categoria_id and c.activo
    join jsonb_to_recordset(v_items) as i(variante_id bigint,cantidad integer) on i.variante_id=v.id
    where a.activo and v.activo and not a.sobre_pedido and i.cantidad>v.existencia
    order by v.id limit 1;
  if found then
    raise exception 'No hay existencias suficientes de "%" (variante %). Solicitadas: %; disponibles: %.',
      v_faltante.nombre, v_faltante.talla_medida, v_faltante.cantidad, v_faltante.existencia using errcode='22023';
  end if;
  if exists(select 1 from public.variantes v join public.articulos a on a.id=v.articulo_id
    join jsonb_to_recordset(v_items) as i(variante_id bigint,cantidad integer) on i.variante_id=v.id
    where (not a.activo or not v.activo or not exists(select 1 from public.categorias c where c.id=a.categoria_id and c.activo)
      or (not a.sobre_pedido and i.cantidad>v.existencia))
      or not exists(select 1 from public.variantes disponible where disponible.articulo_id=a.id and disponible.activo and disponible.existencia>0)) then
    raise exception 'La disponibilidad cambió. Revisa las cantidades de tu solicitud.' using errcode='22023';
  end if;
  if (select sum((a.precio_base+v.recargo)*i.cantidad*100) from jsonb_to_recordset(v_items) as i(variante_id bigint,cantidad integer)
      join public.variantes v on v.id=i.variante_id join public.articulos a on a.id=v.articulo_id) > 9007199254740991 then
    raise exception 'El total supera el importe permitido.' using errcode='22023';
  end if;
  insert into public.carritos(cliente_id) values(null) returning id into v_carrito;
  insert into public.items_carrito(carrito_id,variante_id,cantidad,precio_unitario)
    select v_carrito,v.id,i.cantidad,(a.precio_base+v.recargo) from jsonb_to_recordset(v_items) as i(variante_id bigint,cantidad integer)
      join public.variantes v on v.id=i.variante_id join public.articulos a on a.id=v.articulo_id;
  v_fecha:=clock_timestamp();
  select jsonb_agg(jsonb_build_object('articuloId',a.id,'varianteId',v.id,'cantidad',i.cantidad,'nombre',a.nombre,'categoria',a.categoria,
    'tallaMedida',v.talla_medida,'fotografia',a.fotografia,'precioUnitario',case when a.sobre_pedido then null else (a.precio_base+v.recargo) end,
    'existencia',v.existencia,'sobrePedido',a.sobre_pedido,'problema','') order by v.id) into v_resumen
    from jsonb_to_recordset(v_items) as i(variante_id bigint,cantidad integer) join public.variantes v on v.id=i.variante_id join public.articulos a on a.id=v.articulo_id;
  insert into public.pedidos(cliente_id,carrito_id,origen,fecha_creacion,vence_en,clave_solicitud,resumen_publico,existencias_reservadas)
    values(null,v_carrito,'PUBLICO',v_fecha,v_fecha+interval '120 hours',p_clave,v_resumen,true) returning id into v_id;
  insert into public.items_pedido(pedido_id,variante_id,cantidad,precio_unitario)
    select v_id,variante_id,cantidad,precio_unitario from public.items_carrito where carrito_id=v_carrito;
  update public.variantes v set existencia=v.existencia-c.cantidad
    from public.items_carrito c where c.carrito_id=v_carrito and c.variante_id=v.id and v.existencia>=c.cantidad;
  get diagnostics v_actualizadas = row_count;
  if v_actualizadas<>jsonb_array_length(v_items) then
    raise exception 'La disponibilidad cambió. Revisa las cantidades de tu solicitud.' using errcode='22023';
  end if;
  update public.carritos set cerrado=true where id=v_carrito;
  return jsonb_build_object('id',v_id,'estado','PENDIENTE','fechaCreacion',v_fecha,'venceEn',v_fecha+interval '120 hours','items',v_resumen);
end;
$$;

create or replace function private.restaurar_existencias_pedido_publico_vencido()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_pedido public.pedidos%rowtype;
begin
  select * into v_pedido from public.pedidos where id=old.pedido_id;
  if v_pedido.origen='PUBLICO' and v_pedido.estado='PENDIENTE' and v_pedido.existencias_reservadas
    and v_pedido.vence_en<=clock_timestamp() then
    update public.variantes set existencia=existencia+old.cantidad where id=old.variante_id;
  end if;
  return old;
end;
$$;
revoke all on function private.restaurar_existencias_pedido_publico_vencido() from public,anon,authenticated,service_role;
drop trigger if exists restaurar_existencias_pedido_publico_vencido on public.items_pedido;
create trigger restaurar_existencias_pedido_publico_vencido after delete on public.items_pedido
  for each row execute function private.restaurar_existencias_pedido_publico_vencido();

create or replace function private.registrar_venta(p_clave uuid,p_pedido_id bigint,p_items jsonb,p_importe numeric,p_metodo text,p_confirmaciones bigint[],p_referencia text) returns bigint
language plpgsql security definer set search_path=''
as $$
declare
  anterior public.ventas%rowtype; pedido public.pedidos%rowtype; solicitud jsonb; lineas jsonb; i jsonb;
  v public.variantes%rowtype; a public.articulos%rowtype; ajuste record;
  cantidad integer; reserva integer; precio numeric; v_total numeric:=0; venta bigint; referencia text:=btrim(coalesce(p_referencia,''));
  reserva_publica boolean:=false;
begin
  if not public.es_personal() then raise exception 'Acceso de personal requerido.' using errcode='42501'; end if;
  if p_clave is null or p_importe is null or p_importe<0 or p_importe<>round(p_importe,2) or p_metodo not in('EFECTIVO','TRANSFERENCIA','DEPOSITO','OTRO')
    or p_referencia is null or length(p_referencia)>200 or (p_metodo in('TRANSFERENCIA','DEPOSITO') and referencia='')
    or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>100 then
    raise exception 'Datos de venta inválidos. Verifica el pago y su referencia o folio.' using errcode='22023';
  end if;
  solicitud:=jsonb_build_object('pedidoId',p_pedido_id,'items',p_items,'importePagado',p_importe,'metodoPago',p_metodo,'referenciaPago',referencia,'confirmacionesProveedor',coalesce(p_confirmaciones,'{}'::bigint[]));
  perform pg_advisory_xact_lock(hashtextextended(p_clave::text,2804));
  select * into anterior from public.ventas where clave=p_clave;
  if found then
    if anterior.creado_por<>auth.uid() then raise exception 'Solicitud no accesible.' using errcode='42501'; end if;
    if anterior.solicitud is distinct from solicitud then raise exception 'Esta solicitud ya fue registrada con otro contenido.' using errcode='55000'; end if;
    return anterior.id;
  end if;
  if p_pedido_id is not null then
    select * into pedido from public.pedidos where id=p_pedido_id for update;
    if not found or not (pedido.estado='CONFIRMADO' or (pedido.origen='PUBLICO' and pedido.estado='PENDIENTE')) then
      raise exception 'Selecciona un pedido confirmado o un pedido web pendiente vigente antes de registrar su venta.' using errcode='22023';
    end if;
    if pedido.origen='PUBLICO' and pedido.estado='PENDIENTE' and pedido.vence_en<=clock_timestamp() then
      raise exception 'El pedido web venció y ya no puede registrarse como venta.' using errcode='55000';
    end if;
    if exists(select 1 from public.ventas where pedido_id=p_pedido_id) then raise exception 'El pedido ya tiene una venta registrada.' using errcode='55000'; end if;
    lineas:=p_items;
    reserva_publica:=pedido.origen='PUBLICO' and pedido.existencias_reservadas;
  else
    lineas:=p_items;
  end if;
  perform pg_advisory_xact_lock(2802001);
  if exists(select 1 from jsonb_array_elements(lineas) x where jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'varianteId') is distinct from 'number'
    or (coalesce(x->>'varianteId',''))!~'^[1-9][0-9]*$' or jsonb_typeof(x->'cantidad') is distinct from 'number'
    or (coalesce(x->>'cantidad',''))!~'^[1-9][0-9]*$' or (x->>'cantidad')::numeric>2147483647) then
    raise exception 'Detalle de venta inválido.' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(lineas) x,jsonb_object_keys(x) k where k not in('varianteId','cantidad')) then
    raise exception 'Envía únicamente variante y cantidad; el servidor obtiene los precios.' using errcode='22023';
  end if;
  if (select count(distinct (x->>'varianteId')::bigint) from jsonb_array_elements(lineas) x)<>jsonb_array_length(lineas) then
    raise exception 'Una variante no puede repetirse.' using errcode='22023';
  end if;
  perform v2.id from public.variantes v2 where v2.id in (
    select (x->>'varianteId')::bigint from jsonb_array_elements(lineas) x
    union select ip.variante_id from public.items_pedido ip where reserva_publica and ip.pedido_id=p_pedido_id
  ) order by v2.id for update;
  for i in select value from jsonb_array_elements(lineas) loop
    select * into v from public.variantes where id=(i->>'varianteId')::bigint and activo for update;
    if not found then raise exception 'Una variante está inactiva o no existe.' using errcode='22023'; end if;
    select a2.* into a from public.articulos a2 join public.categorias c on c.id=a2.categoria_id and c.activo
      where a2.id=v.articulo_id and a2.activo for share of a2;
    if not found then raise exception 'Un artículo o categoría está inactivo.' using errcode='22023'; end if;
    cantidad:=(i->>'cantidad')::integer; reserva:=0;
    if reserva_publica then
      select coalesce(max(ip.cantidad),0) into reserva from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=v.id;
    end if;
    if greatest(cantidad-reserva,0)>v.existencia then raise exception 'No hay existencias suficientes para concretar la venta.' using errcode='22023'; end if;
    if p_pedido_id is not null then
      select ip.precio_unitario into precio from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=v.id;
      if not found then precio:=a.precio_base+v.recargo; end if;
    else precio:=a.precio_base+v.recargo; end if;
    if a.sobre_pedido and not(v.id=any(coalesce(p_confirmaciones,'{}'::bigint[])))
      and (p_pedido_id is null or pedido.estado<>'CONFIRMADO' or not exists(select 1 from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=v.id)) then
      raise exception 'Confirma la disponibilidad del proveedor para los artículos sobre pedido.' using errcode='22023';
    end if;
    v_total:=v_total+cantidad*precio;
  end loop;
  if v_total>999999999999.99 then raise exception 'El total supera el importe permitido.' using errcode='22023'; end if;
  if p_importe<>v_total then raise exception 'El pago completo debe coincidir con el total vigente de % MXN. Actualiza los precios y revisa el importe.',v_total using errcode='22023'; end if;
  insert into public.ventas(clave,pedido_id,creado_por,metodo_pago,referencia_pago,total,importe_pagado,solicitud)
    values(p_clave,p_pedido_id,auth.uid(),p_metodo,referencia,v_total,p_importe,solicitud) returning id into venta;
  insert into public.detalle_venta(venta_id,variante_id,articulo_id,nombre,talla_medida,cantidad,precio_unitario)
    select venta,v2.id,a2.id,a2.nombre,v2.talla_medida,(x->>'cantidad')::integer,
      case when p_pedido_id is not null then coalesce((select ip.precio_unitario from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=v2.id),a2.precio_base+v2.recargo) else a2.precio_base+v2.recargo end
    from jsonb_array_elements(lineas) x join public.variantes v2 on v2.id=(x->>'varianteId')::bigint join public.articulos a2 on a2.id=v2.articulo_id;
  if reserva_publica then
    for ajuste in
      select ip.variante_id,ip.cantidad cantidad_reservada,
        coalesce((select (x->>'cantidad')::integer from jsonb_array_elements(lineas) x where (x->>'varianteId')::bigint=ip.variante_id),0) cantidad_venta
      from public.items_pedido ip where ip.pedido_id=p_pedido_id
      union all
      select (x->>'varianteId')::bigint,0,(x->>'cantidad')::integer from jsonb_array_elements(lineas) x
      where not exists(select 1 from public.items_pedido ip where ip.pedido_id=p_pedido_id and ip.variante_id=(x->>'varianteId')::bigint)
      order by 1
    loop
      update public.variantes set existencia=existencia+ajuste.cantidad_reservada-ajuste.cantidad_venta where id=ajuste.variante_id;
    end loop;
  else
    update public.variantes v2 set existencia=v2.existencia-(x->>'cantidad')::integer
      from jsonb_array_elements(lineas) x where v2.id=(x->>'varianteId')::bigint;
  end if;
  if p_pedido_id is not null and pedido.origen='PUBLICO' and pedido.estado='PENDIENTE' then
    update public.pedidos set estado='CONFIRMADO' where id=p_pedido_id;
  end if;
  insert into private.auditoria(actor,operacion,entidad,entidad_id) values(auth.uid(),'REGISTRAR','VENTA',venta::text);
  return venta;
end;
$$;

create or replace function private.confirmar_pedido(p_id bigint,p_confirmaciones bigint[] default '{}')
returns bigint language plpgsql security definer set search_path=''
as $$
declare v_pedido public.pedidos%rowtype;
begin
  if not public.es_personal() then raise exception 'Solo el personal puede confirmar pedidos.' using errcode='42501'; end if;
  select * into v_pedido from public.pedidos where id=p_id for update;
  if not found then raise exception 'El pedido no existe; pudo haber vencido.' using errcode='P0002'; end if;
  if v_pedido.estado='CONFIRMADO' then return p_id; end if;
  if v_pedido.estado<>'PENDIENTE' then raise exception 'Solo puedes confirmar pedidos pendientes.' using errcode='55000'; end if;
  if v_pedido.origen='PUBLICO' and v_pedido.vence_en<=clock_timestamp() then raise exception 'El pedido venció y ya no puede confirmarse.' using errcode='55000'; end if;
  perform v.id from public.items_pedido i join public.variantes v on v.id=i.variante_id join public.articulos a on a.id=v.articulo_id
    join public.categorias c on c.id=a.categoria_id where i.pedido_id=p_id order by v.id for share of v,a;
  if exists(select 1 from public.items_pedido i join public.variantes v on v.id=i.variante_id join public.articulos a on a.id=v.articulo_id
    join public.categorias c on c.id=a.categoria_id where i.pedido_id=p_id and (not a.activo or not v.activo or not c.activo
      or (not v_pedido.existencias_reservadas and not a.sobre_pedido and i.cantidad>v.existencia))) then
    raise exception 'La disponibilidad cambió. Ajusta las existencias antes de confirmar.' using errcode='22023';
  end if;
  if exists(select 1 from public.items_pedido i join public.variantes v on v.id=i.variante_id join public.articulos a on a.id=v.articulo_id
    where i.pedido_id=p_id and a.sobre_pedido and not (i.variante_id=any(coalesce(p_confirmaciones,'{}'::bigint[])))) then
    raise exception 'Confirma con el proveedor las variantes sobre pedido.' using errcode='22023';
  end if;
  update public.pedidos set estado='CONFIRMADO' where id=p_id;
  return p_id;
end;
$$;

notify pgrst,'reload schema';
commit;
