-- Stage 3: checkout creation (table + walk-in), public order status, and
-- customer "Saya di kasir" signal.

create function private.create_order_core(
  p_business_id uuid,
  p_order_type public.order_type,
  p_table_id uuid,
  p_client_order_id uuid,
  p_method text,
  p_items jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_normalized jsonb;
  existing public.orders;
  v_existing_token text;
  v_table public.dining_tables;
  v_priced jsonb;
  v_price_items jsonb;
  v_total bigint;
  v_order_date date;
  v_order_no integer;
  created public.orders;
  v_order_token text;
  v_realtime_topic text;
begin
  if p_client_order_id is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_method is null or p_method not in ('tunai', 'qris') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  v_normalized := private.normalize_order_items(p_items);

  perform pg_advisory_xact_lock(
    hashtextextended(p_business_id::text || ':' || p_client_order_id::text, 0)
  );

  select * into existing from public.orders o
    where o.business_id = p_business_id and o.client_order_id = p_client_order_id;
  if found then
    if existing.payment_method::text <> p_method
       or existing.order_type <> p_order_type
       or existing.table_id is distinct from p_table_id
       or not private.same_order_items(existing.business_id, existing.id, v_normalized) then
      raise sqlstate 'PT409' using message = 'IDEMPOTENCY_CONFLICT';
    end if;
    select a.order_token into v_existing_token
      from private.order_access a where a.order_id = existing.id;
    return jsonb_build_object(
      'replay', true,
      'order_token', v_existing_token,
      'order', private.order_public_json(existing)
    );
  end if;

  if p_order_type = 'meja' then
    select * into v_table from public.dining_tables t
      where t.business_id = p_business_id and t.id = p_table_id;
    if not found or not v_table.is_active then
      raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
    end if;
  end if;

  perform private.require_payment_method(p_business_id, p_method);
  v_priced := private.price_order_items(p_business_id, v_normalized);
  v_total := (v_priced ->> 'total')::bigint;
  v_price_items := v_priced -> 'items';

  v_order_date := (now() at time zone 'Asia/Jakarta')::date;
  insert into public.order_counters (business_id, order_date, last_no)
    values (p_business_id, v_order_date, 1)
  on conflict (business_id, order_date)
    do update set last_no = public.order_counters.last_no + 1
  returning last_no into v_order_no;

  insert into public.orders (
    business_id, client_order_id, order_date, order_no, order_type,
    table_id, table_label, payment_method, status, total
  ) values (
    p_business_id,
    p_client_order_id,
    v_order_date,
    v_order_no,
    p_order_type,
    p_table_id,
    case when p_order_type = 'meja' then v_table.label else null end,
    p_method::public.payment_method,
    'menunggu_bayar',
    v_total
  ) returning * into created;

  insert into public.order_items (
    business_id, order_id, outlet_id, menu_item_id,
    name, outlet_name, unit_price, qty
  )
  select
    p_business_id,
    created.id,
    (item ->> 'outlet_id')::uuid,
    (item ->> 'menu_item_id')::uuid,
    item ->> 'name',
    item ->> 'outlet_name',
    (item ->> 'unit_price')::bigint,
    (item ->> 'qty')::integer
  from jsonb_array_elements(v_price_items) item;

  insert into private.order_access (order_id)
    values (created.id)
    returning order_token, realtime_topic into v_order_token, v_realtime_topic;

  return jsonb_build_object(
    'replay', false,
    'order_token', v_order_token,
    'order', private.order_public_json(created)
  );
end;
$$;

create function public.create_table_order(
  p_table_token text,
  p_client_order_id uuid,
  p_method text,
  p_items jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_table public.dining_tables;
begin
  if p_table_token is null or length(p_table_token) < 32 or length(p_table_token) > 200 then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;
  select * into v_table from public.dining_tables t
    where t.table_token = p_table_token;
  if not found then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;
  return private.create_order_core(
    v_table.business_id,
    'meja',
    v_table.id,
    p_client_order_id,
    p_method,
    p_items
  );
end;
$$;

create function public.create_walk_in_order(
  p_client_order_id uuid,
  p_method text,
  p_items jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
begin
  account := private.require_cashier();
  return private.create_order_core(
    account.business_id,
    'walk_in',
    null,
    p_client_order_id,
    p_method,
    p_items
  );
end;
$$;

create function public.get_order_status(p_order_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_order public.orders;
  v_realtime_topic text;
begin
  if p_order_token is null or length(p_order_token) < 32 or length(p_order_token) > 200 then
    raise sqlstate 'PT404' using message = 'ORDER_NOT_FOUND';
  end if;
  select o.* into v_order
  from public.orders o
  join private.order_access a on a.order_id = o.id
  where a.order_token = p_order_token;
  if not found then
    raise sqlstate 'PT404' using message = 'ORDER_NOT_FOUND';
  end if;
  select a.realtime_topic into v_realtime_topic
    from private.order_access a where a.order_id = v_order.id;
  return jsonb_build_object(
    'order', private.order_public_json(v_order),
    'realtime_topic', v_realtime_topic
  );
end;
$$;

create function public.request_cashier(p_order_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order_id uuid;
  v_order public.orders;
  v_updated public.orders;
begin
  if p_order_token is null or length(p_order_token) < 32 or length(p_order_token) > 200 then
    raise sqlstate 'PT404' using message = 'ORDER_NOT_FOUND';
  end if;
  select o.id into v_order_id
  from public.orders o
  join private.order_access a on a.order_id = o.id
  where a.order_token = p_order_token
  for update of o;
  if not found then
    raise sqlstate 'PT404' using message = 'ORDER_NOT_FOUND';
  end if;
  select * into v_order from public.orders o where o.id = v_order_id;
  if v_order.payment_method <> 'tunai' or v_order.status <> 'menunggu_bayar' then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;
  if v_order.cashier_requested_at is null then
    update public.orders set cashier_requested_at = now()
      where id = v_order.id returning * into v_updated;
  else
    v_updated := v_order;
  end if;
  return jsonb_build_object('cashier_requested_at', v_updated.cashier_requested_at);
end;
$$;

revoke all on function private.create_order_core(uuid, public.order_type, uuid, uuid, text, jsonb)
  from public, anon, authenticated;

revoke all on function public.create_table_order(text, uuid, text, jsonb),
  public.create_walk_in_order(uuid, text, jsonb),
  public.get_order_status(text), public.request_cashier(text)
  from public;
revoke all on function public.create_walk_in_order(uuid, text, jsonb) from anon;

grant execute on function public.create_table_order(text, uuid, text, jsonb),
  public.get_order_status(text), public.request_cashier(text) to anon, authenticated;
grant execute on function public.create_walk_in_order(uuid, text, jsonb) to authenticated;
