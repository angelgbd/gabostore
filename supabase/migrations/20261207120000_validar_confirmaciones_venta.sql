begin;

-- La función privada no debe poder invocarse directamente con un arreglo que
-- contenga NULL: en PostgreSQL, `id = ANY('{NULL}')` produce NULL y un IF con
-- ese resultado no entra en la rama que exige confirmación.
create or replace function public.registrar_venta(
 p_clave uuid,
 p_pedido_id bigint,
 p_items jsonb,
 p_importe numeric,
 p_metodo text,
 p_confirmaciones bigint[] default '{}'
) returns bigint
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(cardinality(p_confirmaciones),0)>100
    or exists(select 1 from unnest(coalesce(p_confirmaciones,'{}'::bigint[])) as confirmacion(id) where id is null) then
  raise exception 'Las confirmaciones del proveedor son inválidas.' using errcode='22023';
 end if;
 return private.registrar_venta(p_clave,p_pedido_id,p_items,p_importe,p_metodo,p_confirmaciones);
end;$$;

-- Solo la envoltura pública valida el arreglo antes de invocar la operación
-- privilegiada. Mantiene la autorización por JWT y evita saltarse la validación.
revoke all on function public.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[])
 from public,anon,authenticated,service_role;
grant execute on function public.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[])
 to authenticated;
revoke all on function private.registrar_venta(uuid,bigint,jsonb,numeric,text,bigint[])
 from public,anon,authenticated,service_role;

notify pgrst,'reload schema';
commit;
