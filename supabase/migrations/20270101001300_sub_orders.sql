-- Stage 3: outlet sub-order queue, history, detail, and status transitions.

create function public.list_sub_orders(
  p_outlet_id uuid,
  p_status text[],
  p_from date,
  p_to date,
  p_limit integer,
  p_offset integer
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  result jsonb;
begin
  account := private.require_account();
  if account.role = 'staf_outlet' and account.outlet_id is distinct from p_outlet_id then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  perform private.require_business_outlet(account.business_id, p_outlet_id);
  if p_limit is null or p_limit < 1 or p_limit > 101
     or p_offset is null or p_offset < 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_status is not null and not (
    p_status <@ array['masuk','diproses','siap','selesai','ditolak']::text[]
  ) then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select coalesce(jsonb_agg(private.sub_order_json(s) order by s.paid_at desc, s.id desc), '[]'::jsonb)
    into result
  from (
    select * from public.sub_orders so
    where so.business_id = account.business_id
      and so.outlet_id = p_outlet_id
      and (p_status is null or cardinality(p_status) = 0 or so.status::text = any(p_status))
      and (p_from is null or (so.paid_at at time zone 'Asia/Jakarta')::date >= p_from)
      and (p_to is null or (so.paid_at at time zone 'Asia/Jakarta')::date <= p_to)
    order by so.paid_at desc, so.id desc
    limit p_limit offset p_offset
  ) s;
  return result;
end;
$$;

create function public.get_sub_order(p_sub_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  target public.sub_orders;
begin
  account := private.require_account();
  select * into target from public.sub_orders s
    where s.id = p_sub_order_id
      and s.business_id = account.business_id
      and (
        account.role = 'kasir'
        or (account.role = 'staf_outlet' and s.outlet_id = account.outlet_id)
      );
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  return private.sub_order_json(target);
end;
$$;

create function public.set_sub_order_status(
  p_sub_order_id uuid,
  p_status text,
  p_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.sub_orders;
  updated public.sub_orders;
  v_status public.sub_order_status;
  v_reason text;
  v_allowed boolean;
begin
  account := private.require_account();
  if p_status is null or p_status not in ('masuk','diproses','siap','selesai','ditolak') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  v_status := p_status::public.sub_order_status;
  if p_reason is not null then
    v_reason := regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  end if;
  if v_status = 'ditolak' then
    if v_reason is null or length(v_reason) < 1 or length(v_reason) > 500 then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
  elsif p_reason is not null and length(v_reason) > 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;

  select * into current from public.sub_orders s
    where s.id = p_sub_order_id
      and s.business_id = account.business_id
      and (
        account.role = 'kasir'
        or (account.role = 'staf_outlet' and s.outlet_id = account.outlet_id)
      )
    for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;

  v_allowed :=
    (current.status = 'masuk' and v_status in ('diproses', 'ditolak'))
    or (current.status = 'diproses' and v_status in ('siap', 'ditolak'))
    or (current.status = 'siap' and v_status = 'selesai');
  if not v_allowed then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;

  update public.sub_orders set
    status = v_status,
    rejection_reason = case when v_status = 'ditolak' then v_reason else null end,
    updated_at = now()
  where id = current.id
  returning * into updated;
  return private.sub_order_json(updated);
end;
$$;

revoke all on function public.list_sub_orders(uuid, text[], date, date, integer, integer),
  public.get_sub_order(uuid), public.set_sub_order_status(uuid, text, text)
  from public, anon;
grant execute on function public.list_sub_orders(uuid, text[], date, date, integer, integer),
  public.get_sub_order(uuid), public.set_sub_order_status(uuid, text, text)
  to authenticated;
