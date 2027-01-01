-- The owner is always the subject of the verified JWT. No caller-supplied
-- user_id, business_id, role, or default outlet id is accepted.
create function private.onboard_business(p_name text, p_kind text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  business public.businesses;
  account public.staff_accounts;
  default_id uuid;
  display_name text;
begin
  if caller is null then
    raise sqlstate 'PT401' using message = 'UNAUTHENTICATED';
  end if;
  p_name := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if p_name is null or length(p_name) not between 1 and 120
     or p_kind is null or p_kind not in ('kantin', 'cafe') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;

  -- Serialize concurrent first requests even before a membership row exists.
  perform pg_advisory_xact_lock(hashtextextended(caller::text, 0));
  select coalesce(nullif(left(btrim(u.raw_user_meta_data ->> 'name'), 120), ''), p_name)
    into display_name
  from auth.users u
  where u.id = caller and u.email_confirmed_at is not null and u.email is not null
    and u.deleted_at is null and not u.is_anonymous
    and (u.banned_until is null or u.banned_until <= now());
  if not found then
    raise sqlstate 'PT403' using message = 'FORBIDDEN';
  end if;

  select * into account from public.staff_accounts where user_id = caller;
  if found then
    if not account.is_active or account.role <> 'kasir' then
      raise sqlstate 'PT403' using message = 'FORBIDDEN';
    end if;
    select * into strict business from public.businesses where id = account.business_id;
    if business.name <> p_name or business.kind::text <> p_kind then
      raise sqlstate 'PT409' using message = 'IDEMPOTENCY_CONFLICT';
    end if;
    select id into strict default_id from public.outlets
      where business_id = business.id and is_default;
  else
    insert into public.businesses (name, kind) values (p_name, p_kind::public.business_kind)
      returning * into business;
    insert into public.outlets (business_id, name, is_default) values (business.id, p_name, true)
      returning id into default_id;
    insert into public.staff_accounts (user_id, business_id, role, name)
      values (caller, business.id, 'kasir', display_name);
  end if;
  return jsonb_build_object(
    'business', jsonb_build_object('id', business.id, 'name', business.name, 'kind', business.kind),
    'default_outlet_id', default_id
  );
end;
$$;

create function public.onboard_business(name text, kind text default 'kantin') returns jsonb
language sql security invoker set search_path = ''
as $$
  select private.onboard_business($1, $2)
$$;

-- Expose only whether the current business can accept QRIS, never its merchant details.
create function private.qris_enabled() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from private.payment_connections
    where business_id = (select (private.active_account()).business_id) and is_active
  )
$$;

create function public.get_me() returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  profile jsonb;
begin
  select jsonb_build_object(
    'user_id', s.user_id,
    'name', s.name,
    'role', s.role,
    'outlet_id', s.outlet_id,
    'business', jsonb_build_object('id', b.id, 'name', b.name, 'kind', b.kind),
    'payment_methods', array_remove(array[
      case when b.kind = 'kantin' then 'tunai' end,
      case when private.qris_enabled() then 'qris' end
    ], null)
  ) into profile
  from public.staff_accounts s join public.businesses b on b.id = s.business_id
  where s.user_id = auth.uid();
  if not found then
    raise sqlstate 'PT403' using message = 'FORBIDDEN';
  end if;
  return profile;
end;
$$;

revoke all on function private.onboard_business(text, text), public.onboard_business(text, text),
  private.qris_enabled(), public.get_me() from public, anon, authenticated;
grant execute on function private.onboard_business(text, text), public.onboard_business(text, text),
  private.qris_enabled(), public.get_me() to authenticated;
