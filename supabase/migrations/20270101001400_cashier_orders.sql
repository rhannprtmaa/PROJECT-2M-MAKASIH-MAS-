-- Stage 3: cashier order list, detail, and receipt data.

create function public.list_orders(
  p_limit integer,
  p_offset integer,
  p_status text,
  p_payment_method text,
  p_outlet_id uuid,
  p_from date,
  p_to date,
  p_order_no integer
) returns jsonb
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
  if p_status is not null and p_status not in ('menunggu_bayar','lunas','dibatalkan','kedaluwarsa') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_payment_method is not null and p_payment_method not in ('tunai', 'qris') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_order_no is not null and p_order_no <= 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_outlet_id is not null then
    perform private.require_business_outlet(account.business_id, p_outlet_id);
  end if;

  select coalesce(jsonb_agg(private.order_summary_json(o) order by o.cashier_requested_at desc nulls last, o.created_at desc, o.id desc), '[]'::jsonb)
    into result
  from (
    select o.* from public.orders o
    where o.business_id = account.business_id
      and (p_status is null or o.status::text = p_status)
      and (p_payment_method is null or o.payment_method::text = p_payment_method)
      and (p_order_no is null or o.order_no = p_order_no)
      and (p_from is null or o.order_date >= p_from)
      and (p_to is null or o.order_date <= p_to)
      and (
        p_outlet_id is null
        or exists (
          select 1 from public.order_items oi
          where oi.business_id = o.business_id and oi.order_id = o.id
            and oi.outlet_id = p_outlet_id
        )
      )
    order by o.cashier_requested_at desc nulls last, o.created_at desc, o.id desc
    limit p_limit offset p_offset
  ) o;
  return result;
end;
$$;

create function public.get_order(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  target public.orders;
begin
  account := private.require_cashier();
  select * into target from public.orders o
    where o.id = p_order_id and o.business_id = account.business_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  return jsonb_build_object('order', private.order_detail_json(target));
end;
$$;

create function public.get_receipt(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.orders;
  v_business_name text;
  v_cashier_name text;
begin
  account := private.require_cashier();
  select * into current from public.orders o
    where o.id = p_order_id and o.business_id = account.business_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if current.status <> 'lunas' then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;
  select b.name into v_business_name from public.businesses b where b.id = current.business_id;
  if current.payment_method = 'tunai' then
    select sa.name into v_cashier_name
    from public.payments p
    join public.shifts sh on sh.business_id = p.business_id and sh.id = p.shift_id
    join public.staff_accounts sa on sa.business_id = sh.business_id and sa.user_id = sh.cashier_id
    where p.business_id = current.business_id and p.order_id = current.id and p.status = 'paid';
  end if;
  return jsonb_build_object(
    'order_id', current.id,
    'business_name', v_business_name,
    'order_no', current.order_no,
    'order_label', private.order_label(current.order_no),
    'order_date', current.order_date,
    'order_type', current.order_type,
    'table', private.table_snapshot(current.business_id, current.table_id),
    'items', private.order_items_json(current),
    'total', current.total,
    'payment_method', current.payment_method,
    'paid_at', current.paid_at,
    'cashier_name', v_cashier_name
  );
end;
$$;

revoke all on function public.list_orders(integer, integer, text, text, uuid, date, date, integer),
  public.get_order(uuid), public.get_receipt(uuid) from public, anon;
grant execute on function public.list_orders(integer, integer, text, text, uuid, date, date, integer),
  public.get_order(uuid), public.get_receipt(uuid) to authenticated;
