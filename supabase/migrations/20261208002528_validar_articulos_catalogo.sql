begin;

alter table public.articulos
  drop constraint articulos_precio_base_check,
  add constraint articulos_precio_base_check check (precio_base > 0),
  add constraint articulos_nombre_longitud_check check (length(btrim(nombre)) between 1 and 120);

create unique index articulos_nombre_normalizado_idx
  on public.articulos (lower(btrim(nombre)));

create or replace function public.crear_articulo(
  p_nombre text, p_categoria text, p_precio_base numeric,
  p_fotografia text default '', p_sobre_pedido boolean default false,
  p_variantes jsonb default '[]'::jsonb
)
returns bigint language plpgsql security invoker set search_path = ''
as $$
declare v_id bigint;
begin
  if jsonb_typeof(p_variantes) is distinct from 'array' then
    raise exception 'variantes debe ser una lista.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_variantes) = 0 then
    raise exception 'Agrega al menos una variante.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_variantes) v
             where jsonb_typeof(v) <> 'object'
                or jsonb_typeof(v -> 'existencia') is distinct from 'number'
                or (v ->> 'existencia') !~ '^[0-9]+$'
                or jsonb_typeof(v -> 'talla_medida') is distinct from 'string') then
    raise exception 'Cada variante requiere talla_medida y existencia entera no negativa.' using errcode = '22023';
  end if;
  if p_precio_base is null or p_precio_base <= 0 or p_precio_base <> round(p_precio_base, 2) then
    raise exception 'El precio base debe ser mayor que cero y admitir hasta dos decimales.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_nombre, ''))) not between 1 and 120 then
    raise exception 'El nombre admite entre 1 y 120 caracteres.' using errcode = '22023';
  end if;
  insert into public.articulos(nombre, categoria, precio_base, fotografia, sobre_pedido)
    values (btrim(p_nombre), btrim(p_categoria), p_precio_base, p_fotografia, p_sobre_pedido)
    returning id into v_id;
  insert into public.variantes(articulo_id, talla_medida, existencia)
    select v_id, btrim(v.talla_medida), v.existencia
    from jsonb_to_recordset(p_variantes) as v(talla_medida text, existencia integer);
  return v_id;
end;
$$;

commit;
