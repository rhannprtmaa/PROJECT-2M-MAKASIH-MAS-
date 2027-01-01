-- Stage 2: public menu resolution from an active table QR token.
-- Only active outlets, active categories, and active + available items are
-- returned. The token is the capability; no customer account is required.

create function public.resolve_menu(p_table_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  dining public.dining_tables;
  business public.businesses;
  methods jsonb := '[]'::jsonb;
  outlet_list jsonb;
begin
  if p_table_token is null or length(p_table_token) < 32 then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;
  select * into dining from public.dining_tables
    where table_token = p_table_token and is_active;
  if not found then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;
  select * into business from public.businesses where id = dining.business_id;
  if not found then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;

  if business.kind = 'kantin' then
    methods := methods || '["tunai"]'::jsonb;
  end if;
  if exists (
    select 1 from private.payment_connections c
    where c.business_id = business.id and c.is_active
  ) then
    methods := methods || '["qris"]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id,
      'name', o.name,
      'categories', o.categories
    ) order by lower(o.name), o.id), '[]'::jsonb)
    into outlet_list
  from (
    select o.id, o.name,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', c.id,
            'name', c.name,
            'items', (
              select coalesce(jsonb_agg(jsonb_build_object(
                  'id', m.id,
                  'name', m.name,
                  'description', m.description,
                  'price', m.price,
                  'image_path', m.image_path
                ) order by lower(m.name), m.id), '[]'::jsonb)
              from public.menu_items m
              where m.business_id = o.business_id and m.outlet_id = o.id
                and m.category_id = c.id and m.is_active and m.is_available
            )
          ) order by lower(c.name), c.id), '[]'::jsonb)
        from public.menu_categories c
        where c.business_id = o.business_id and c.outlet_id = o.id and c.is_active
          and exists (
            select 1 from public.menu_items mi
            where mi.business_id = o.business_id and mi.outlet_id = o.id
              and mi.category_id = c.id and mi.is_active and mi.is_available
          )
      ) as categories
    from public.outlets o
    where o.business_id = business.id and o.is_active
  ) o
  where jsonb_array_length(o.categories) > 0;

  return jsonb_build_object(
    'business', jsonb_build_object('id', business.id, 'name', business.name, 'kind', business.kind),
    'table', jsonb_build_object('id', dining.id, 'label', dining.label, 'zone', dining.zone),
    'payment_methods', methods,
    'outlets', outlet_list
  );
end;
$$;

revoke all on function public.resolve_menu(text) from public;
grant execute on function public.resolve_menu(text) to anon, authenticated;
