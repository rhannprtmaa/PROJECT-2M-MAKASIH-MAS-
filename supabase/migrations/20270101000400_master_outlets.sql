-- Stage 2: shared validation helpers and outlet/category management.
-- Identity and scope always come from auth.uid() through staff_accounts.

create function private.require_account() returns public.staff_accounts
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
begin
  if auth.uid() is null then
    raise sqlstate 'PT401' using message = 'UNAUTHENTICATED';
  end if;
  select * into account from private.active_account();
  if account.user_id is null then
    raise sqlstate 'PT403' using message = 'FORBIDDEN';
  end if;
  return account;
end;
$$;

create function private.require_cashier() returns public.staff_accounts
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
begin
  account := private.require_account();
  if account.role <> 'kasir' then
    raise sqlstate 'PT403' using message = 'FORBIDDEN';
  end if;
  return account;
end;
$$;

create function private.ensure_object(p_value jsonb, p_allowed text[], p_allow_empty boolean) returns void
language plpgsql immutable set search_path = ''
as $$
declare
  key text;
  count_keys integer := 0;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'object' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  for key in select jsonb_object_keys(p_value) loop
    if not (key = any(p_allowed)) then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    count_keys := count_keys + 1;
  end loop;
  if not p_allow_empty and count_keys = 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
end;
$$;

create function private.required_text(p_object jsonb, p_key text, p_max integer) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  value text;
begin
  if not (p_object ? p_key) or jsonb_typeof(p_object -> p_key) <> 'string' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  value := regexp_replace(p_object ->> p_key, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if length(value) not between 1 and p_max then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return value;
end;
$$;

create function private.optional_text(p_object jsonb, p_key text, p_max integer, p_current text) returns text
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
  if length(value) > p_max then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return value;
end;
$$;

create function private.optional_bool(p_object jsonb, p_key text, p_current boolean) returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  if not (p_object ? p_key) then
    return p_current;
  end if;
  if jsonb_typeof(p_object -> p_key) <> 'boolean' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return (p_object ->> p_key)::boolean;
end;
$$;

create function private.required_bool(p_object jsonb, p_key text) returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  if not (p_object ? p_key) or jsonb_typeof(p_object -> p_key) <> 'boolean' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return (p_object ->> p_key)::boolean;
end;
$$;

create function private.outlet_row(p_outlet public.outlets) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_outlet.id,
    'name', p_outlet.name,
    'description', p_outlet.description,
    'address', p_outlet.address,
    'phone', p_outlet.phone,
    'is_default', p_outlet.is_default,
    'is_active', p_outlet.is_active
  )
$$;

create function private.category_row(p_category public.menu_categories) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_category.id,
    'outlet_id', p_category.outlet_id,
    'name', p_category.name,
    'is_active', p_category.is_active
  )
$$;

create function private.require_business_outlet(p_business_id uuid, p_outlet_id uuid) returns public.outlets
language plpgsql stable security definer set search_path = ''
as $$
declare
  outlet public.outlets;
begin
  select * into outlet from public.outlets
    where id = p_outlet_id and business_id = p_business_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  return outlet;
end;
$$;

create function public.list_outlets(p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  result jsonb;
begin
  account := private.require_cashier();
  if p_limit is null or p_limit < 1 or p_limit > 101
     or p_offset is null or p_offset < 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select coalesce(jsonb_agg(private.outlet_row(o) order by o.is_default desc, o.created_at, o.id), '[]'::jsonb)
    into result
  from (
    select * from public.outlets
    where business_id = account.business_id
    order by is_default desc, created_at, id
    limit p_limit offset p_offset
  ) o;
  return result;
end;
$$;

create function public.create_outlet(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  business_kind public.business_kind;
  v_name text;
  v_description text;
  v_address text;
  v_phone text;
  v_active boolean;
  created public.outlets;
begin
  account := private.require_cashier();
  select kind into business_kind from public.businesses where id = account.business_id;
  if business_kind = 'cafe' then
    raise sqlstate 'PT403' using message = 'FORBIDDEN';
  end if;
  perform private.ensure_object(p_payload, array['name','description','address','phone','is_active'], false);
  v_name := private.required_text(p_payload, 'name', 120);
  v_description := private.optional_text(p_payload, 'description', 500, null);
  v_address := private.optional_text(p_payload, 'address', 500, null);
  v_phone := private.optional_text(p_payload, 'phone', 40, null);
  v_active := private.optional_bool(p_payload, 'is_active', true);
  insert into public.outlets (business_id, name, description, address, phone, is_default, is_active)
    values (account.business_id, v_name, v_description, v_address, v_phone, false, v_active)
    returning * into created;
  return private.outlet_row(created);
end;
$$;

create function public.update_outlet(p_outlet_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.outlets;
  updated public.outlets;
begin
  account := private.require_cashier();
  perform private.ensure_object(p_patch, array['name','description','address','phone','is_active'], false);
  select * into current from public.outlets
    where id = p_outlet_id and business_id = account.business_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  update public.outlets set
    name = case when p_patch ? 'name' then private.required_text(p_patch, 'name', 120) else current.name end,
    description = private.optional_text(p_patch, 'description', 500, current.description),
    address = private.optional_text(p_patch, 'address', 500, current.address),
    phone = private.optional_text(p_patch, 'phone', 40, current.phone),
    is_active = private.optional_bool(p_patch, 'is_active', current.is_active)
  where id = current.id
  returning * into updated;
  return private.outlet_row(updated);
end;
$$;

create function public.list_categories(p_outlet_id uuid, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  result jsonb;
begin
  account := private.require_cashier();
  perform private.require_business_outlet(account.business_id, p_outlet_id);
  if p_limit is null or p_limit < 1 or p_limit > 101
     or p_offset is null or p_offset < 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select coalesce(jsonb_agg(private.category_row(c) order by lower(c.name), c.id), '[]'::jsonb)
    into result
  from (
    select * from public.menu_categories
    where business_id = account.business_id and outlet_id = p_outlet_id
    order by lower(name), id
    limit p_limit offset p_offset
  ) c;
  return result;
end;
$$;

create function public.create_category(p_outlet_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  created public.menu_categories;
begin
  account := private.require_cashier();
  perform private.require_business_outlet(account.business_id, p_outlet_id);
  perform private.ensure_object(p_payload, array['name','is_active'], false);
  insert into public.menu_categories (business_id, outlet_id, name, is_active)
    values (
      account.business_id,
      p_outlet_id,
      private.required_text(p_payload, 'name', 120),
      private.optional_bool(p_payload, 'is_active', true)
    )
    returning * into created;
  return private.category_row(created);
end;
$$;

create function public.update_category(p_category_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.menu_categories;
  updated public.menu_categories;
begin
  account := private.require_cashier();
  perform private.ensure_object(p_patch, array['name','is_active'], false);
  select * into current from public.menu_categories
    where id = p_category_id and business_id = account.business_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  update public.menu_categories set
    name = case when p_patch ? 'name' then private.required_text(p_patch, 'name', 120) else current.name end,
    is_active = private.optional_bool(p_patch, 'is_active', current.is_active)
  where id = current.id
  returning * into updated;
  return private.category_row(updated);
end;
$$;

-- Internal helpers stay callable only by the security-definer RPCs above.
revoke all on function private.require_account(), private.require_cashier(),
  private.ensure_object(jsonb, text[], boolean), private.required_text(jsonb, text, integer),
  private.optional_text(jsonb, text, integer, text), private.optional_bool(jsonb, text, boolean),
  private.required_bool(jsonb, text), private.outlet_row(public.outlets),
  private.category_row(public.menu_categories), private.require_business_outlet(uuid, uuid)
  from public, anon, authenticated;

revoke all on function public.list_outlets(integer, integer), public.create_outlet(jsonb),
  public.update_outlet(uuid, jsonb), public.list_categories(uuid, integer, integer),
  public.create_category(uuid, jsonb), public.update_category(uuid, jsonb) from public, anon;
grant execute on function public.list_outlets(integer, integer), public.create_outlet(jsonb),
  public.update_outlet(uuid, jsonb), public.list_categories(uuid, integer, integer),
  public.create_category(uuid, jsonb), public.update_category(uuid, jsonb) to authenticated;
