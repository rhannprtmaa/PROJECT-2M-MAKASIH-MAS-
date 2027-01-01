-- Stage 2: menu item management and availability toggle.

create function private.required_uuid(p_object jsonb, p_key text) returns uuid
language plpgsql immutable set search_path = ''
as $$
declare
  value text;
begin
  if not (p_object ? p_key) or jsonb_typeof(p_object -> p_key) <> 'string' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  value := p_object ->> p_key;
  if value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return value::uuid;
end;
$$;

create function private.required_price(p_object jsonb, p_key text) returns public.rupiah
language plpgsql immutable set search_path = ''
as $$
declare
  raw_text text;
  amount numeric;
begin
  if not (p_object ? p_key) or jsonb_typeof(p_object -> p_key) <> 'number' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  raw_text := p_object ->> p_key;
  amount := raw_text::numeric;
  if amount < 0 or amount > 9007199254740991 or amount <> trunc(amount) then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return (amount::bigint)::public.rupiah;
end;
$$;

create function private.optional_image_path(
  p_object jsonb, p_key text, p_business_id uuid, p_outlet_id uuid, p_current text
) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  value text;
begin
  if not (p_object ? p_key) then
    return p_current;
  end if;
  if jsonb_typeof(p_object -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_object -> p_key) <> 'string' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  value := regexp_replace(p_object ->> p_key, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if value = '' then
    return null;
  end if;
  if length(value) > 300
     or value !~ ('^' || p_business_id::text || '/' || p_outlet_id::text || '/[a-zA-Z0-9_-]+\.(jpe?g|png|webp)$') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return value;
end;
$$;

create function private.menu_item_row(p_item public.menu_items) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_item.id,
    'outlet_id', p_item.outlet_id,
    'category_id', p_item.category_id,
    'name', p_item.name,
    'description', p_item.description,
    'price', p_item.price,
    'image_path', p_item.image_path,
    'is_active', p_item.is_active,
    'is_available', p_item.is_available
  )
$$;

create function public.list_menu_items(p_outlet_id uuid, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  result jsonb;
begin
  account := private.require_account();
  perform private.require_business_outlet(account.business_id, p_outlet_id);
  if account.role = 'staf_outlet' and account.outlet_id <> p_outlet_id then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 101
     or p_offset is null or p_offset < 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select coalesce(jsonb_agg(private.menu_item_row(m) order by lower(m.name), m.id), '[]'::jsonb)
    into result
  from (
    select * from public.menu_items
    where business_id = account.business_id and outlet_id = p_outlet_id
    order by lower(name), id
    limit p_limit offset p_offset
  ) m;
  return result;
end;
$$;

create function public.create_menu_item(p_outlet_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  v_category uuid;
  created public.menu_items;
begin
  account := private.require_cashier();
  perform private.require_business_outlet(account.business_id, p_outlet_id);
  perform private.ensure_object(p_payload,
    array['category_id','name','description','price','image_path','is_active','is_available'], false);
  v_category := private.required_uuid(p_payload, 'category_id');
  if not exists (
    select 1 from public.menu_categories
    where id = v_category and business_id = account.business_id and outlet_id = p_outlet_id
  ) then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  insert into public.menu_items (
    business_id, outlet_id, category_id, name, description, price, image_path, is_active, is_available
  ) values (
    account.business_id,
    p_outlet_id,
    v_category,
    private.required_text(p_payload, 'name', 120),
    private.optional_text(p_payload, 'description', 500, null),
    private.required_price(p_payload, 'price'),
    private.optional_image_path(p_payload, 'image_path', account.business_id, p_outlet_id, null),
    private.optional_bool(p_payload, 'is_active', true),
    private.optional_bool(p_payload, 'is_available', true)
  ) returning * into created;
  return private.menu_item_row(created);
end;
$$;

create function public.update_menu_item(p_item_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.menu_items;
  updated public.menu_items;
  v_category uuid;
begin
  account := private.require_cashier();
  perform private.ensure_object(p_patch,
    array['category_id','name','description','price','image_path','is_active','is_available'], false);
  select * into current from public.menu_items
    where id = p_item_id and business_id = account.business_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  v_category := current.category_id;
  if p_patch ? 'category_id' then
    v_category := private.required_uuid(p_patch, 'category_id');
    if not exists (
      select 1 from public.menu_categories
      where id = v_category and business_id = account.business_id and outlet_id = current.outlet_id
    ) then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
  end if;
  update public.menu_items set
    category_id = v_category,
    name = case when p_patch ? 'name' then private.required_text(p_patch, 'name', 120) else current.name end,
    description = private.optional_text(p_patch, 'description', 500, current.description),
    price = case when p_patch ? 'price' then private.required_price(p_patch, 'price') else current.price end,
    image_path = private.optional_image_path(p_patch, 'image_path', account.business_id, current.outlet_id, current.image_path),
    is_active = private.optional_bool(p_patch, 'is_active', current.is_active),
    is_available = private.optional_bool(p_patch, 'is_available', current.is_available)
  where id = current.id
  returning * into updated;
  return private.menu_item_row(updated);
end;
$$;

create function public.set_menu_availability(p_item_id uuid, p_is_available boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  updated public.menu_items;
begin
  account := private.require_account();
  if p_is_available is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select * into updated from public.menu_items
  where id = p_item_id
    and business_id = account.business_id
    and (
      account.role = 'kasir'
      or (account.role = 'staf_outlet' and outlet_id = account.outlet_id)
    )
  for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  update public.menu_items set is_available = p_is_available
    where id = updated.id returning * into updated;
  return jsonb_build_object('id', updated.id, 'is_available', updated.is_available);
end;
$$;

revoke all on function private.required_uuid(jsonb, text), private.required_price(jsonb, text),
  private.optional_image_path(jsonb, text, uuid, uuid, text),
  private.menu_item_row(public.menu_items) from public, anon, authenticated;

revoke all on function public.list_menu_items(uuid, integer, integer),
  public.create_menu_item(uuid, jsonb), public.update_menu_item(uuid, jsonb),
  public.set_menu_availability(uuid, boolean) from public, anon;
grant execute on function public.list_menu_items(uuid, integer, integer),
  public.create_menu_item(uuid, jsonb), public.update_menu_item(uuid, jsonb),
  public.set_menu_availability(uuid, boolean) to authenticated;
