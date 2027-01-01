-- Stage 2: dining table management and QR token rotation.

create function private.table_row(p_table public.dining_tables) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_table.id,
    'label', p_table.label,
    'zone', p_table.zone,
    'is_active', p_table.is_active,
    'table_token', p_table.table_token
  )
$$;

create function public.list_tables(p_limit integer, p_offset integer) returns jsonb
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
  select coalesce(jsonb_agg(private.table_row(t) order by lower(t.label), t.id), '[]'::jsonb)
    into result
  from (
    select * from public.dining_tables
    where business_id = account.business_id
    order by lower(label), id
    limit p_limit offset p_offset
  ) t;
  return result;
end;
$$;

create function public.create_table(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  created public.dining_tables;
begin
  account := private.require_cashier();
  perform private.ensure_object(p_payload, array['label','zone','is_active'], false);
  begin
    insert into public.dining_tables (business_id, label, zone, is_active)
      values (
        account.business_id,
        private.required_text(p_payload, 'label', 60),
        private.optional_text(p_payload, 'zone', 60, null),
        private.optional_bool(p_payload, 'is_active', true)
      )
      returning * into created;
  exception when unique_violation then
    raise sqlstate 'PT409' using message = 'ALREADY_EXISTS';
  end;
  return private.table_row(created);
end;
$$;

create function public.update_table(p_table_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.dining_tables;
  updated public.dining_tables;
begin
  account := private.require_cashier();
  perform private.ensure_object(p_patch, array['label','zone','is_active'], false);
  select * into current from public.dining_tables
    where id = p_table_id and business_id = account.business_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  begin
    update public.dining_tables set
      label = case when p_patch ? 'label' then private.required_text(p_patch, 'label', 60) else current.label end,
      zone = private.optional_text(p_patch, 'zone', 60, current.zone),
      is_active = private.optional_bool(p_patch, 'is_active', current.is_active)
    where id = current.id
    returning * into updated;
  exception when unique_violation then
    raise sqlstate 'PT409' using message = 'ALREADY_EXISTS';
  end;
  return private.table_row(updated);
end;
$$;

create function public.rotate_table_token(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  updated public.dining_tables;
begin
  account := private.require_cashier();
  update public.dining_tables
    set table_token = encode(extensions.gen_random_bytes(32), 'hex')
    where id = p_table_id and business_id = account.business_id
    returning * into updated;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  return private.table_row(updated);
end;
$$;

revoke all on function private.table_row(public.dining_tables) from public, anon, authenticated;

revoke all on function public.list_tables(integer, integer), public.create_table(jsonb),
  public.update_table(uuid, jsonb), public.rotate_table_token(uuid) from public, anon;
grant execute on function public.list_tables(integer, integer), public.create_table(jsonb),
  public.update_table(uuid, jsonb), public.rotate_table_token(uuid) to authenticated;
