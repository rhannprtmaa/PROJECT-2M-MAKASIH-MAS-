-- Stage 3: cashier cash confirmation and cash order void.

create function public.confirm_cash_payment(p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.orders;
  active_shift public.shifts;
  updated public.orders;
  v_paid_at timestamptz;
begin
  account := private.require_cashier();
  select * into current from public.orders o
    where o.id = p_order_id and o.business_id = account.business_id
    for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if current.payment_method <> 'tunai' then
    raise sqlstate 'PT409' using message = 'PAYMENT_METHOD_UNAVAILABLE';
  end if;
  if current.status = 'lunas' then
    return jsonb_build_object('order', private.order_detail_json(current));
  end if;
  if current.status <> 'menunggu_bayar' then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;

  select * into active_shift from public.shifts s
    where s.business_id = account.business_id and s.closed_at is null
    for update;
  if not found then
    raise sqlstate 'PT409' using message = 'SHIFT_REQUIRED';
  end if;

  v_paid_at := now();
  insert into public.payments (
    business_id, order_id, shift_id, method, amount, status, paid_at
  ) values (
    account.business_id, current.id, active_shift.id, 'tunai', current.total, 'paid', v_paid_at
  );
  update public.orders set status = 'lunas', paid_at = v_paid_at
    where id = current.id
    returning * into updated;
  perform private.finalize_order_payment(updated, v_paid_at);
  return jsonb_build_object('order', private.order_detail_json(updated));
end;
$$;

create function public.void_cash_order(p_order_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.orders;
  updated public.orders;
  v_reason text;
begin
  account := private.require_cashier();
  v_reason := regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if p_reason is null or length(v_reason) < 1 or length(v_reason) > 500 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select * into current from public.orders o
    where o.id = p_order_id and o.business_id = account.business_id
    for update;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if current.payment_method <> 'tunai' then
    raise sqlstate 'PT409' using message = 'PAYMENT_METHOD_UNAVAILABLE';
  end if;
  if current.status <> 'menunggu_bayar' then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;
  update public.orders set
    status = 'dibatalkan',
    cancelled_at = now(),
    cancelled_by = account.user_id,
    cancellation_reason = v_reason
  where id = current.id
  returning * into updated;
  return jsonb_build_object('order', private.order_detail_json(updated));
end;
$$;

revoke all on function public.confirm_cash_payment(uuid), public.void_cash_order(uuid, text)
  from public, anon;
grant execute on function public.confirm_cash_payment(uuid), public.void_cash_order(uuid, text)
  to authenticated;
