-- Stage 2: outlet staff account listing, linking, and activation.
-- Auth account creation/banning happens in the Edge Function via the Admin
-- API; these functions validate scope and persist the staff membership.

create function private.normalize_email(p_email text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  value text;
begin
  if p_email is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  value := lower(regexp_replace(p_email, '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  if length(value) not between 3 and 254
     or value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return value;
end;
$$;

create function private.staff_row(p_account public.staff_accounts, p_email text) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p_account.user_id,
    'email', p_email,
    'name', p_account.name,
    'outlet_id', p_account.outlet_id,
    'is_active', p_account.is_active
  )
$$;

create function public.list_staff(p_limit integer, p_offset integer) returns jsonb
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
  select coalesce(jsonb_agg(private.staff_row(s, u.email) order by lower(s.name), s.user_id), '[]'::jsonb)
    into result
  from (
    select * from public.staff_accounts
    where business_id = account.business_id and role = 'staf_outlet'
    order by lower(name), user_id
    limit p_limit offset p_offset
  ) s
  join auth.users u on u.id = s.user_id;
  return result;
end;
$$;

create function public.prepare_staff_create(p_outlet_id uuid, p_email text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  v_kind public.business_kind;
  v_email text;
  existing auth.users;
begin
  account := private.require_cashier();
  select b.kind into v_kind from public.businesses b where b.id = account.business_id;
  if v_kind = 'cafe' then
    raise sqlstate 'PT403' using message = 'FORBIDDEN';
  end if;
  v_email := private.normalize_email(p_email);
  perform private.require_business_outlet(account.business_id, p_outlet_id);
  if exists (
    select 1 from public.staff_accounts
    where business_id = account.business_id and outlet_id = p_outlet_id
  ) then
    raise sqlstate 'PT409' using message = 'ALREADY_EXISTS';
  end if;
  select * into existing from auth.users u
    where lower(u.email) = v_email
    order by u.created_at
    limit 1;
  if found then
    if existing.deleted_at is null
       and existing.email_confirmed_at is not null
       and not existing.is_anonymous
       and (existing.banned_until is null or existing.banned_until <= now())
       and existing.raw_app_meta_data ->> 'multipos_business_id' = account.business_id::text
       and existing.raw_app_meta_data ->> 'multipos_outlet_id' = p_outlet_id::text
       and not exists (select 1 from public.staff_accounts where user_id = existing.id) then
      return jsonb_build_object(
        'state', 'resume', 'user_id', existing.id, 'business_id', account.business_id
      );
    end if;
    raise sqlstate 'PT409' using message = 'ALREADY_EXISTS';
  end if;
  return jsonb_build_object('state', 'create', 'business_id', account.business_id);
end;
$$;

create function public.link_staff_account(
  p_user_id uuid, p_email text, p_name text, p_outlet_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  v_kind public.business_kind;
  v_email text;
  v_display_name text;
  target auth.users;
  existing public.staff_accounts;
  created public.staff_accounts;
begin
  account := private.require_cashier();
  select b.kind into v_kind from public.businesses b where b.id = account.business_id;
  if v_kind = 'cafe' then
    raise sqlstate 'PT403' using message = 'FORBIDDEN';
  end if;
  v_email := private.normalize_email(p_email);
  v_display_name := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if v_display_name is null or length(v_display_name) not between 1 and 120 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  perform private.require_business_outlet(account.business_id, p_outlet_id);
  select * into existing from public.staff_accounts where user_id = p_user_id for update;
  if found then
    if existing.business_id = account.business_id
       and existing.role = 'staf_outlet' and existing.outlet_id = p_outlet_id then
      return private.staff_row(existing, v_email);
    end if;
    raise sqlstate 'PT409' using message = 'ALREADY_EXISTS';
  end if;
  if exists (
    select 1 from public.staff_accounts
    where business_id = account.business_id and outlet_id = p_outlet_id
  ) then
    raise sqlstate 'PT409' using message = 'ALREADY_EXISTS';
  end if;
  select * into target from auth.users u where u.id = p_user_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if lower(target.email) <> v_email
     or target.deleted_at is not null
     or target.email_confirmed_at is null
     or target.is_anonymous
     or (target.banned_until is not null and target.banned_until > now())
     or target.raw_app_meta_data ->> 'multipos_business_id' <> account.business_id::text
     or target.raw_app_meta_data ->> 'multipos_outlet_id' <> p_outlet_id::text then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  begin
    insert into public.staff_accounts (user_id, business_id, role, outlet_id, name, is_active)
      values (p_user_id, account.business_id, 'staf_outlet', p_outlet_id, v_display_name, true)
      returning * into created;
  exception when unique_violation then
    raise sqlstate 'PT409' using message = 'ALREADY_EXISTS';
  end;
  return private.staff_row(created, v_email);
end;
$$;

create function public.staff_target(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  target public.staff_accounts;
  v_email text;
begin
  account := private.require_cashier();
  select s.* into target
  from public.staff_accounts s
  where s.user_id = p_user_id and s.business_id = account.business_id and s.role = 'staf_outlet';
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  select u.email into v_email from auth.users u where u.id = target.user_id;
  return private.staff_row(target, v_email);
end;
$$;

create function public.set_staff_active(p_user_id uuid, p_is_active boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  updated public.staff_accounts;
  v_email text;
begin
  account := private.require_cashier();
  if p_is_active is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  update public.staff_accounts set is_active = p_is_active
    where user_id = p_user_id and business_id = account.business_id and role = 'staf_outlet'
    returning * into updated;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  select u.email into v_email from auth.users u where u.id = updated.user_id;
  return private.staff_row(updated, v_email);
end;
$$;

revoke all on function private.normalize_email(text),
  private.staff_row(public.staff_accounts, text) from public, anon, authenticated;

revoke all on function public.list_staff(integer, integer),
  public.prepare_staff_create(uuid, text),
  public.link_staff_account(uuid, text, text, uuid),
  public.staff_target(uuid), public.set_staff_active(uuid, boolean) from public, anon;
grant execute on function public.list_staff(integer, integer),
  public.prepare_staff_create(uuid, text),
  public.link_staff_account(uuid, text, text, uuid),
  public.staff_target(uuid), public.set_staff_active(uuid, boolean) to authenticated;
