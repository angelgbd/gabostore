-- Caso 26: el detalle público conserva las variantes activas aunque estén agotadas.
-- El listado general sigue mostrando únicamente artículos con existencia.
CREATE OR REPLACE FUNCTION private.obtener_catalogo(p_articulo_id bigint DEFAULT NULL::bigint, p_limite integer DEFAULT 100, p_desde integer DEFAULT 0)
 RETURNS TABLE(articulo_id bigint, nombre text, categoria text, precio_base numeric, fotografia text, sobre_pedido boolean, variantes jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if p_limite is null or p_desde is null or p_limite<1 or p_limite>100 or p_desde<0 then raise exception 'Página inválida.' using errcode='22023';end if;
 return query select a.id,a.nombre,a.categoria,case when a.sobre_pedido then null else a.precio_base end,a.fotografia,a.sobre_pedido,
 (select jsonb_agg(jsonb_build_object('id',v.id,'talla_medida',v.talla_medida,'existencia',v.existencia,'recargo',case when a.sobre_pedido then null else v.recargo end) order by v.id) from public.variantes v where v.articulo_id=a.id and v.activo)
 from public.articulos a join public.categorias c on c.id=a.categoria_id and c.activo
 where a.activo and (p_articulo_id is null or a.id=p_articulo_id) and exists(select 1 from public.variantes v where v.articulo_id=a.id and v.activo and (p_articulo_id is not null or v.existencia>0))
 order by a.nombre,a.id limit p_limite offset p_desde;
end;$function$
