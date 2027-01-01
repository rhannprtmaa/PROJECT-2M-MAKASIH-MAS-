-- Stage 3: cashier dashboard (today WIB) and sales report (payment date WIB).

create function public.get_dashboard() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  v_today date;
  v_cash bigint;
  v_qris bigint;
  v_outlet_revenue bigint;
  v_order_count integer;
  v_unpaid integer;
  v_active_subs jsonb;
  v_unavailable jsonb;
  v_active_shift jsonb;
begin
  account := private.require_cashier();
  v_today := (now() at time zone 'Asia/Jakarta')::date;

  select
    coalesce(sum(p.amount) filter (where p.method = 'tunai'), 0)::bigint,
    coalesce(sum(p.amount) filter (where p.method = 'qris'), 0)::bigint
  into v_cash, v_qris
  from public.payments p
  where p.business_id = account.business_id
    and p.status = 'paid'
    and (p.paid_at at time zone 'Asia/Jakarta')::date = v_today;

  select coalesce(sum(s.total), 0)::bigint
  into v_outlet_revenue
  from public.sub_orders s
  where s.business_id = account.business_id
    and s.status <> 'ditolak'
    and (s.paid_at at time zone 'Asia/Jakarta')::date = v_today;

  select count(*)::integer into v_order_count
  from public.orders o
  where o.business_id = account.business_id and o.order_date = v_today;

  select count(*)::integer into v_unpaid
  from public.orders o
  where o.business_id = account.business_id and o.status = 'menunggu_bayar';

  select coalesce(jsonb_agg(jsonb_build_object(
      'outlet_id', x.outlet_id,
      'outlet_name', x.outlet_name,
      'count', x.active_count
    ) order by x.outlet_name, x.outlet_id), '[]'::jsonb)
  into v_active_subs
  from (
    select s.outlet_id, o.name as outlet_name, count(*)::integer as active_count
    from public.sub_orders s
    join public.outlets o on o.business_id = s.business_id and o.id = s.outlet_id
    where s.business_id = account.business_id
      and s.status in ('masuk', 'diproses', 'siap')
    group by s.outlet_id, o.name
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id,
      'name', x.name,
      'outlet_id', x.outlet_id
    ) order by x.outlet_name, x.name, x.id), '[]'::jsonb)
  into v_unavailable
  from (
    select mi.id, mi.name, mi.outlet_id, o.name as outlet_name
    from public.menu_items mi
    join public.outlets o on o.business_id = mi.business_id and o.id = mi.outlet_id
    where mi.business_id = account.business_id
      and mi.is_active
      and not mi.is_available
  ) x;

  select private.shift_summary(s) into v_active_shift
  from public.shifts s
  where s.business_id = account.business_id and s.closed_at is null;

  return jsonb_build_object(
    'date', v_today,
    'gross_received', jsonb_build_object('cash', v_cash, 'qris', v_qris),
    'outlet_revenue', v_outlet_revenue,
    'order_count', v_order_count,
    'unpaid_order_count', v_unpaid,
    'active_sub_orders_by_outlet', v_active_subs,
    'unavailable_items', v_unavailable,
    'active_shift', v_active_shift
  );
end;
$$;

create function public.get_sales_report(p_from date, p_to date, p_outlet_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  v_cash bigint;
  v_qris bigint;
  v_outlets jsonb;
begin
  account := private.require_cashier();
  if p_from is null or p_to is null or p_from > p_to then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_outlet_id is not null then
    perform private.require_business_outlet(account.business_id, p_outlet_id);
  end if;

  select
    coalesce(sum(p.amount) filter (where p.method = 'tunai'), 0)::bigint,
    coalesce(sum(p.amount) filter (where p.method = 'qris'), 0)::bigint
  into v_cash, v_qris
  from public.payments p
  where p.business_id = account.business_id
    and p.status = 'paid'
    and (p.paid_at at time zone 'Asia/Jakarta')::date between p_from and p_to;

  select coalesce(jsonb_agg(jsonb_build_object(
      'outlet_id', x.outlet_id,
      'outlet_name', x.outlet_name,
      'revenue', x.revenue,
      'sub_order_count', x.sub_order_count
    ) order by x.outlet_name, x.outlet_id), '[]'::jsonb)
  into v_outlets
  from (
    select
      s.outlet_id,
      o.name as outlet_name,
      sum(s.total)::bigint as revenue,
      count(*)::integer as sub_order_count
    from public.sub_orders s
    join public.outlets o on o.business_id = s.business_id and o.id = s.outlet_id
    where s.business_id = account.business_id
      and s.status <> 'ditolak'
      and (s.paid_at at time zone 'Asia/Jakarta')::date between p_from and p_to
      and (p_outlet_id is null or s.outlet_id = p_outlet_id)
    group by s.outlet_id, o.name
  ) x;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'gross_received', jsonb_build_object('cash', v_cash, 'qris', v_qris),
    'outlet_sales', v_outlets
  );
end;
$$;

revoke all on function public.get_dashboard(), public.get_sales_report(date, date, uuid)
  from public, anon;
grant execute on function public.get_dashboard(), public.get_sales_report(date, date, uuid)
  to authenticated;
