-- Stage 3: shared order validation, pricing, JSON projections, and
-- payment finalization helpers.

create function private.order_label(p_order_no integer) returns text
language sql immutable set search_path = ''
as $$
  select '#' || case
    when p_order_no < 1000 then lpad(p_order_no::text, 4, '0')
    else p_order_no::text
  end
$$;

create function private.normalize_order_items(p_items jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  element jsonb;
  v_id uuid;
  v_qty integer;
  v_ids uuid[] := '{}';
  v_qtys integer[] := '{}';
  v_index integer;
  v_result jsonb := '[]'::jsonb;
  v_raw_id text;
  v_raw_qty text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  for element in select jsonb_array_elements(p_items) loop
    perform private.ensure_object(element, array['menu_item_id','qty'], false);
    if coalesce(jsonb_typeof(element -> 'menu_item_id'), '') <> 'string'
       or coalesce(jsonb_typeof(element -> 'qty'), '') <> 'number' then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    v_raw_id := element ->> 'menu_item_id';
    if v_raw_id is null
       or v_raw_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    v_raw_qty := element ->> 'qty';
    if v_raw_qty is null or v_raw_qty !~ '^[0-9]+$' then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    v_id := v_raw_id::uuid;
    v_qty := v_raw_qty::integer;
    if v_qty is null or v_qty < 1 or v_qty > 99 then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    v_index := array_position(v_ids, v_id);
    if v_index is null then
      v_ids := array_append(v_ids, v_id);
      v_qtys := array_append(v_qtys, v_qty);
    else
      if v_qtys[v_index] + v_qty > 99 then
        raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
      end if;
      v_qtys[v_index] := v_qtys[v_index] + v_qty;
    end if;
  end loop;
  for v_index in 1..array_length(v_ids, 1) loop
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'menu_item_id', v_ids[v_index],
      'qty', v_qtys[v_index]
    ));
  end loop;
  return v_result;
end;
$$;

create function private.same_order_items(
  p_business_id uuid, p_order_id uuid, p_items jsonb
) returns boolean
language sql stable security definer set search_path = ''
as $$
  with requested as (
    select (item ->> 'menu_item_id')::uuid as id, (item ->> 'qty')::integer as qty
    from jsonb_array_elements(p_items) item
  ),
  actual as (
    select oi.menu_item_id as id, oi.qty
    from public.order_items oi
    where oi.business_id = p_business_id and oi.order_id = p_order_id
  )
  select not exists (
    (select id, qty from requested except select id, qty from actual)
    union all
    (select id, qty from actual except select id, qty from requested)
  )
$$;

create function private.require_payment_method(p_business_id uuid, p_method text) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_kind public.business_kind;
begin
  if p_method is null or p_method not in ('tunai', 'qris') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select b.kind into v_kind from public.businesses b where b.id = p_business_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  if p_method = 'tunai' then
    if v_kind <> 'kantin' then
      raise sqlstate 'PT409' using message = 'PAYMENT_METHOD_UNAVAILABLE';
    end if;
    return 'tunai';
  end if;
  if not exists (
    select 1 from private.payment_connections c
    where c.business_id = p_business_id and c.is_active
  ) then
    raise sqlstate 'PT409' using message = 'PAYMENT_METHOD_UNAVAILABLE';
  end if;
  -- QRIS charging is wired in the Midtrans stage; never create a half-paid order.
  raise sqlstate 'PT503' using message = 'SERVICE_UNAVAILABLE';
end;
$$;

create function private.price_order_items(
  p_business_id uuid, p_normalized jsonb
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  element jsonb;
  v_id uuid;
  v_qty integer;
  v_outlet_id uuid;
  v_outlet_name text;
  v_name text;
  v_price bigint;
  v_subtotal bigint;
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
begin
  for element in select jsonb_array_elements(p_normalized) loop
    v_id := (element ->> 'menu_item_id')::uuid;
    v_qty := (element ->> 'qty')::integer;
    select mi.outlet_id, o.name, mi.name, mi.price::bigint
      into v_outlet_id, v_outlet_name, v_name, v_price
    from public.menu_items mi
    join public.menu_categories c
      on c.business_id = mi.business_id and c.outlet_id = mi.outlet_id and c.id = mi.category_id
    join public.outlets o
      on o.business_id = mi.business_id and o.id = mi.outlet_id
    where mi.business_id = p_business_id and mi.id = v_id
      and mi.is_active and mi.is_available and c.is_active and o.is_active;
    if not found then
      raise sqlstate 'PT409' using message = 'ITEM_UNAVAILABLE';
    end if;
    v_subtotal := v_price * v_qty;
    if v_subtotal > 9007199254740991 or v_total > 9007199254740991 - v_subtotal then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    v_total := v_total + v_subtotal;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'menu_item_id', v_id,
      'outlet_id', v_outlet_id,
      'outlet_name', v_outlet_name,
      'name', v_name,
      'unit_price', v_price,
      'qty', v_qty,
      'subtotal', v_subtotal
    ));
  end loop;
  if v_total <= 0 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

create function private.table_snapshot(p_business_id uuid, p_table_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_table_id is null then
    return null;
  end if;
  select jsonb_build_object('id', t.id, 'label', t.label, 'zone', t.zone)
    into v_result
  from public.dining_tables t
  where t.business_id = p_business_id and t.id = p_table_id;
  return v_result;
end;
$$;

create function private.order_items_json(p_order public.orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'outlet_id', oi.outlet_id,
      'outlet_name', oi.outlet_name,
      'name', oi.name,
      'qty', oi.qty,
      'unit_price', oi.unit_price,
      'subtotal', oi.subtotal
    ) order by oi.outlet_name, oi.name, oi.id), '[]'::jsonb)
  from public.order_items oi
  where oi.business_id = p_order.business_id and oi.order_id = p_order.id
$$;

create function private.order_payment_json(p_order public.orders) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  payment public.payments;
  v_status text;
begin
  select * into payment from public.payments
    where business_id = p_order.business_id and order_id = p_order.id;
  if found then
    return jsonb_build_object(
      'method', p_order.payment_method,
      'status', payment.status,
      'qr_image_url', payment.qr_image_url,
      'expires_at', payment.expires_at
    );
  end if;
  v_status := case p_order.status
    when 'dibatalkan' then 'cancelled'
    when 'kedaluwarsa' then 'expired'
    else 'pending'
  end;
  return jsonb_build_object(
    'method', p_order.payment_method,
    'status', v_status,
    'qr_image_url', null,
    'expires_at', null
  );
end;
$$;

create function private.order_base_json(p_order public.orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_order.id,
    'order_type', p_order.order_type,
    'order_no', p_order.order_no,
    'order_label', private.order_label(p_order.order_no),
    'order_date', p_order.order_date,
    'status', p_order.status,
    'table', private.table_snapshot(p_order.business_id, p_order.table_id),
    'total', p_order.total,
    'created_at', p_order.created_at,
    'paid_at', p_order.paid_at,
    'cashier_requested_at', p_order.cashier_requested_at
  )
$$;

create function private.sub_order_items_json(p_sub_order public.sub_orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', oi.name,
      'qty', oi.qty,
      'unit_price', oi.unit_price,
      'subtotal', oi.subtotal
    ) order by oi.name, oi.id), '[]'::jsonb)
  from public.order_items oi
  where oi.business_id = p_sub_order.business_id and oi.sub_order_id = p_sub_order.id
$$;

create function private.sub_order_json(p_sub_order public.sub_orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_sub_order.id,
    'outlet_id', p_sub_order.outlet_id,
    'outlet_name', p_sub_order.outlet_name,
    'order_no', p_sub_order.order_no,
    'order_label', private.order_label(p_sub_order.order_no),
    'order_date', p_sub_order.order_date,
    'order_type', p_sub_order.order_type,
    'table_label', p_sub_order.table_label,
    'status', p_sub_order.status,
    'total', p_sub_order.total,
    'paid_at', p_sub_order.paid_at,
    'updated_at', p_sub_order.updated_at,
    'rejection_reason', p_sub_order.rejection_reason,
    'items', private.sub_order_items_json(p_sub_order)
  )
$$;

create function private.order_sub_orders_json(p_order public.orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(private.sub_order_json(s) order by s.outlet_name, s.id), '[]'::jsonb)
  from public.sub_orders s
  where s.business_id = p_order.business_id and s.order_id = p_order.id
$$;

create function private.public_sub_orders_json(p_order public.orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'outlet_name', s.outlet_name,
      'status', s.status
    ) order by s.outlet_name, s.id), '[]'::jsonb)
  from public.sub_orders s
  where s.business_id = p_order.business_id and s.order_id = p_order.id
$$;

create function private.order_public_json(p_order public.orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.order_base_json(p_order) || jsonb_build_object(
    'items', private.order_items_json(p_order),
    'payment', private.order_payment_json(p_order),
    'sub_orders', private.public_sub_orders_json(p_order)
  )
$$;

create function private.order_summary_json(p_order public.orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.order_base_json(p_order) || jsonb_build_object(
    'payment', private.order_payment_json(p_order) - 'qr_image_url' - 'expires_at'
  )
$$;

create function private.order_detail_json(p_order public.orders) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.order_base_json(p_order) || jsonb_build_object(
    'items', private.order_items_json(p_order),
    'payment', private.order_payment_json(p_order),
    'sub_orders', private.order_sub_orders_json(p_order),
    'cancellation_reason', p_order.cancellation_reason,
    'cancelled_at', p_order.cancelled_at
  )
$$;

create function private.finalize_order_payment(
  p_order public.orders, p_paid_at timestamptz
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.sub_orders (
    business_id, order_id, outlet_id, outlet_name, order_date, order_no,
    order_type, table_label, status, total, paid_at
  )
  select
    p_order.business_id,
    p_order.id,
    oi.outlet_id,
    min(oi.outlet_name),
    p_order.order_date,
    p_order.order_no,
    p_order.order_type,
    p_order.table_label,
    'masuk',
    sum(oi.subtotal)::bigint::public.rupiah,
    p_paid_at
  from public.order_items oi
  where oi.business_id = p_order.business_id and oi.order_id = p_order.id
  group by oi.outlet_id
  on conflict (order_id, outlet_id) do nothing;

  update public.order_items oi
    set sub_order_id = s.id
  from public.sub_orders s
  where oi.business_id = p_order.business_id
    and oi.order_id = p_order.id
    and oi.sub_order_id is null
    and s.business_id = p_order.business_id
    and s.order_id = p_order.id
    and s.outlet_id = oi.outlet_id;
end;
$$;

revoke all on function private.order_label(integer),
  private.normalize_order_items(jsonb),
  private.same_order_items(uuid, uuid, jsonb),
  private.require_payment_method(uuid, text),
  private.price_order_items(uuid, jsonb),
  private.table_snapshot(uuid, uuid),
  private.order_items_json(public.orders),
  private.order_payment_json(public.orders),
  private.order_base_json(public.orders),
  private.sub_order_items_json(public.sub_orders),
  private.sub_order_json(public.sub_orders),
  private.order_sub_orders_json(public.orders),
  private.public_sub_orders_json(public.orders),
  private.order_public_json(public.orders),
  private.order_summary_json(public.orders),
  private.order_detail_json(public.orders),
  private.finalize_order_payment(public.orders, timestamptz)
  from public, anon, authenticated;
