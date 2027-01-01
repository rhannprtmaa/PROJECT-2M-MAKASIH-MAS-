-- Stage 3: cashier shifts. One open shift per business, serialized by row locks.

create function private.require_rupiah(p_value bigint) returns public.rupiah
language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null or p_value < 0 or p_value > 9007199254740991 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return p_value::public.rupiah;
end;
$$;

create function private.shift_summary(p_shift public.shifts) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cash bigint;
  v_qris bigint;
  v_count integer;
  v_expected bigint;
begin
  select
    coalesce(sum(amount) filter (where method = 'tunai'), 0)::bigint,
    coalesce(sum(amount) filter (where method = 'qris'), 0)::bigint,
    count(*)::integer
  into v_cash, v_qris, v_count
  from public.payments
  where business_id = p_shift.business_id
    and shift_id = p_shift.id
    and status = 'paid';
  v_expected := coalesce(p_shift.expected_cash, p_shift.opening_cash + v_cash);
  return jsonb_build_object(
    'id', p_shift.id,
    'opened_at', p_shift.opened_at,
    'closed_at', p_shift.closed_at,
    'opening_cash', p_shift.opening_cash,
    'expected_cash', v_expected,
    'actual_cash', p_shift.actual_cash,
    'difference', p_shift.difference,
    'cash_received', v_cash,
    'qris_received', v_qris,
    'paid_order_count', v_count
  );
end;
$$;

create function public.list_shifts(p_limit integer, p_offset integer) returns jsonb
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
  select coalesce(jsonb_agg(private.shift_summary(s) order by s.opened_at desc, s.id desc), '[]'::jsonb)
    into result
  from (
    select * from public.shifts
    where business_id = account.business_id
    order by opened_at desc, id desc
    limit p_limit offset p_offset
  ) s;
  return result;
end;
$$;

create function public.get_current_shift() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.shifts;
begin
  account := private.require_cashier();
  select * into current from public.shifts
    where business_id = account.business_id and closed_at is null;
  if not found then
    return null;
  end if;
  return private.shift_summary(current);
end;
$$;

create function public.open_shift(p_opening_cash bigint) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  v_opening public.rupiah;
  created public.shifts;
begin
  account := private.require_cashier();
  v_opening := private.require_rupiah(p_opening_cash);
  begin
    insert into public.shifts (business_id, cashier_id, opening_cash)
      values (account.business_id, account.user_id, v_opening)
      returning * into created;
  exception when unique_violation then
    raise sqlstate 'PT409' using message = 'SHIFT_ALREADY_OPEN';
  end;
  return private.shift_summary(created);
end;
$$;

create function public.close_shift(p_shift_id uuid, p_actual_cash bigint) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.shifts;
  updated public.shifts;
  v_actual public.rupiah;
  v_cash bigint;
  v_expected bigint;
begin
  account := private.require_cashier();
  v_actual := private.require_rupiah(p_actual_cash);
  select * into current from public.shifts
    where id = p_shift_id and business_id = account.business_id
    for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if current.closed_at is not null then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;
  select coalesce(sum(amount), 0)::bigint into v_cash
  from public.payments
  where business_id = account.business_id
    and shift_id = current.id
    and method = 'tunai'
    and status = 'paid';
  v_expected := current.opening_cash + v_cash;
  if v_expected > 9007199254740991 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  update public.shifts set
    closed_at = now(),
    expected_cash = v_expected,
    actual_cash = v_actual
  where id = current.id
  returning * into updated;
  return private.shift_summary(updated);
end;
$$;

revoke all on function private.require_rupiah(bigint), private.shift_summary(public.shifts)
  from public, anon, authenticated;

revoke all on function public.list_shifts(integer, integer), public.get_current_shift(),
  public.open_shift(bigint), public.close_shift(uuid, bigint) from public, anon;
grant execute on function public.list_shifts(integer, integer), public.get_current_shift(),
  public.open_shift(bigint), public.close_shift(uuid, bigint) to authenticated;
