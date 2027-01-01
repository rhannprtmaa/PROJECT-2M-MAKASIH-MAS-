-- Stage 4: Midtrans QRIS billing state, verified status application,
-- cancellation requests, and reconciliation support.

alter table public.payments
  add column cancel_reason text,
  add column cancel_requested_by uuid,
  add column reconcile_attempts integer not null default 0,
  add constraint payments_cancel_reason_check
    check (cancel_reason is null or length(btrim(cancel_reason)) between 1 and 500),
  add constraint payments_reconcile_attempts_check check (reconcile_attempts >= 0),
  add constraint payments_cancel_requested_by_fkey
    foreign key (business_id, cancel_requested_by)
    references public.staff_accounts (business_id, user_id);

-- QRIS requires an active Midtrans connection. The placeholder from Stage 3
-- is replaced with the real availability check. Availability projections for
-- the cashier app and public menu use the same provider check.
create or replace function private.qris_enabled() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from private.payment_connections
    where business_id = (select (private.active_account()).business_id)
      and provider = 'midtrans' and is_active
  )
$$;

create or replace function public.resolve_menu(p_table_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  dining public.dining_tables;
  business public.businesses;
  methods jsonb := '[]'::jsonb;
  outlet_list jsonb;
begin
  if p_table_token is null or length(p_table_token) < 32 then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;
  select * into dining from public.dining_tables
    where table_token = p_table_token and is_active;
  if not found then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;
  select * into business from public.businesses where id = dining.business_id;
  if not found then
    raise sqlstate 'PT404' using message = 'TABLE_NOT_FOUND';
  end if;

  if business.kind = 'kantin' then
    methods := methods || '["tunai"]'::jsonb;
  end if;
  if exists (
    select 1 from private.payment_connections c
    where c.business_id = business.id and c.provider = 'midtrans' and c.is_active
  ) then
    methods := methods || '["qris"]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id,
      'name', o.name,
      'categories', o.categories
    ) order by lower(o.name), o.id), '[]'::jsonb)
    into outlet_list
  from (
    select o.id, o.name,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', c.id,
            'name', c.name,
            'items', (
              select coalesce(jsonb_agg(jsonb_build_object(
                  'id', m.id,
                  'name', m.name,
                  'description', m.description,
                  'price', m.price,
                  'image_path', m.image_path
                ) order by lower(m.name), m.id), '[]'::jsonb)
              from public.menu_items m
              where m.business_id = o.business_id and m.outlet_id = o.id
                and m.category_id = c.id and m.is_active and m.is_available
            )
          ) order by lower(c.name), c.id), '[]'::jsonb)
        from public.menu_categories c
        where c.business_id = o.business_id and c.outlet_id = o.id and c.is_active
          and exists (
            select 1 from public.menu_items mi
            where mi.business_id = o.business_id and mi.outlet_id = o.id
              and mi.category_id = c.id and mi.is_active and mi.is_available
          )
      ) as categories
    from public.outlets o
    where o.business_id = business.id and o.is_active
  ) o
  where jsonb_array_length(o.categories) > 0;

  return jsonb_build_object(
    'business', jsonb_build_object('id', business.id, 'name', business.name, 'kind', business.kind),
    'table', jsonb_build_object('id', dining.id, 'label', dining.label, 'zone', dining.zone),
    'payment_methods', methods,
    'outlets', outlet_list
  );
end;
$$;

create or replace function private.require_payment_method(p_business_id uuid, p_method text)
returns text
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
    where c.business_id = p_business_id and c.provider = 'midtrans' and c.is_active
  ) then
    raise sqlstate 'PT409' using message = 'PAYMENT_METHOD_UNAVAILABLE';
  end if;
  return 'qris';
end;
$$;

create or replace function private.create_order_core(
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
  v_connection private.payment_connections;
  v_shift public.shifts;
  v_payment_id uuid;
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
  if p_method = 'qris' then
    select * into v_connection from private.payment_connections c
      where c.business_id = p_business_id and c.provider = 'midtrans' and c.is_active;
    if not found then
      raise sqlstate 'PT409' using message = 'PAYMENT_METHOD_UNAVAILABLE';
    end if;
    -- Serialize with close_shift and bind the bill to this shift before any
    -- external Midtrans call happens.
    select * into v_shift from public.shifts s
      where s.business_id = p_business_id and s.closed_at is null
      for update;
    if not found then
      raise sqlstate 'PT409' using message = 'SHIFT_REQUIRED';
    end if;
  end if;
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

  if p_method = 'qris' then
    v_payment_id := gen_random_uuid();
    insert into public.payments (
      id, business_id, order_id, shift_id, method, amount, status,
      connection_id, provider_ref, next_reconcile_at
    ) values (
      v_payment_id,
      p_business_id,
      created.id,
      v_shift.id,
      'qris',
      v_total,
      'creating',
      v_connection.id,
      'MP-' || replace(v_payment_id::text, '-', ''),
      now()
    );
  end if;

  return jsonb_build_object(
    'replay', false,
    'order_token', v_order_token,
    'order', private.order_public_json(created)
  );
end;
$$;

-- Internal representation used by Edge Functions only. Never expose secrets,
-- only the environment variable name stored in secret_ref.
create function private.qris_context(p_payment public.payments) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'payment_id', p.id,
    'order_id', p.order_id,
    'business_id', p.business_id,
    'provider', c.provider,
    'environment', c.environment,
    'merchant_id', c.merchant_id,
    'secret_ref', c.secret_ref,
    'provider_ref', p.provider_ref,
    'amount', p.amount,
    'status', p.status,
    'transaction_id', p.provider_transaction_id,
    'qr_image_url', p.qr_image_url,
    'expires_at', p.expires_at,
    'cancel_requested_at', p.cancel_requested_at,
    'cancel_reason', p.cancel_reason,
    'reconcile_attempts', p.reconcile_attempts,
    'order_status', o.status
  )
  from public.payments p
  join private.payment_connections c
    on c.business_id = p.business_id and c.id = p.connection_id
  join public.orders o
    on o.business_id = p.business_id and o.id = p.order_id
  where p.id = p_payment.id
$$;

create function private.qris_backoff(p_pending boolean, p_attempt integer) returns interval
language sql immutable set search_path = ''
as $$
  select make_interval(secs => least(
    (case when p_pending then 10 else 5 end)
      * (1 << least(greatest(coalesce(p_attempt, 0), 0), 8)),
    case when p_pending then 300 else 120 end
  ))
$$;

create function public.get_qris_payment_context(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_payment public.payments;
begin
  if p_order_id is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select * into v_payment from public.payments p where p.order_id = p_order_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  return private.qris_context(v_payment);
end;
$$;

create function public.get_qris_payment_by_ref(p_provider_ref text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_payment public.payments;
begin
  if p_provider_ref is null or length(p_provider_ref) not between 1 and 128 then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  select * into v_payment from public.payments p
    where p.provider_ref = p_provider_ref and p.method = 'qris';
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  return private.qris_context(v_payment);
end;
$$;

create function public.claim_qris_creating_payment(p_order_id uuid, p_lease_seconds integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_payment public.payments;
begin
  if p_order_id is null or p_lease_seconds is null
     or p_lease_seconds < 1 or p_lease_seconds > 300 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select * into v_payment from public.payments p
    where p.order_id = p_order_id
    for update;
  if not found then
    return null;
  end if;
  if v_payment.method <> 'qris' or v_payment.status <> 'creating'
     or v_payment.provider_transaction_id is not null
     or v_payment.cancel_requested_at is not null
     or (v_payment.next_reconcile_at is not null and v_payment.next_reconcile_at > now()) then
    return null;
  end if;
  update public.payments set
    next_reconcile_at = now() + make_interval(secs => p_lease_seconds)
  where id = v_payment.id
  returning * into v_payment;
  return private.qris_context(v_payment);
end;
$$;

create function public.claim_qris_reconcile(p_limit integer, p_lease_seconds integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_payment public.payments;
  v_claimed public.payments;
  v_result jsonb := '[]'::jsonb;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100
     or p_lease_seconds is null or p_lease_seconds < 1 or p_lease_seconds > 600 then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  for v_payment in
    select p.* from public.payments p
    where p.method = 'qris'
      and p.status in ('creating', 'pending')
      and p.next_reconcile_at is not null
      and p.next_reconcile_at <= now()
    order by p.next_reconcile_at, p.id
    limit p_limit
    for update skip locked
  loop
    update public.payments set
      next_reconcile_at = now() + make_interval(secs => p_lease_seconds)
    where id = v_payment.id
    returning * into v_claimed;
    v_result := v_result || jsonb_build_array(private.qris_context(v_claimed));
  end loop;
  return v_result;
end;
$$;

create function public.apply_qris_status(p_payment_id uuid, p_observation jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order_id uuid;
  v_payment public.payments;
  v_payment_updated public.payments;
  v_order public.orders;
  v_order_updated public.orders;
  v_source text;
  v_provider_status text;
  v_target public.payment_status;
  v_tx text;
  v_qr text;
  v_expires timestamptz;
  v_paid_at timestamptz;
  v_outcome text;
  v_reason text;
  v_new_qr text;
  v_new_expires timestamptz;
  v_next_reconcile timestamptz;
begin
  if p_payment_id is null or p_observation is null
     or jsonb_typeof(p_observation) <> 'object' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if coalesce(jsonb_typeof(p_observation -> 'source'), '') <> 'string'
     or coalesce(jsonb_typeof(p_observation -> 'provider_status'), '') <> 'string' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  v_source := p_observation ->> 'source';
  v_provider_status := p_observation ->> 'provider_status';
  if v_source not in ('charge', 'webhook', 'reconcile', 'cancel') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  v_target := case v_provider_status
    when 'pending' then 'pending'::public.payment_status
    when 'settlement' then 'paid'::public.payment_status
    when 'expire' then 'expired'::public.payment_status
    when 'cancel' then 'cancelled'::public.payment_status
    when 'deny' then 'cancelled'::public.payment_status
    when 'failure' then 'failed'::public.payment_status
  end;
  if v_target is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;

  if p_observation ? 'transaction_id' then
    if jsonb_typeof(p_observation -> 'transaction_id') not in ('string', 'null') then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    if jsonb_typeof(p_observation -> 'transaction_id') = 'string' then
      v_tx := btrim(p_observation ->> 'transaction_id');
      if v_tx !~ '^[A-Za-z0-9._:-]{1,128}$' then
        raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
      end if;
    end if;
  end if;
  if p_observation ? 'qr_image_url' then
    if jsonb_typeof(p_observation -> 'qr_image_url') not in ('string', 'null') then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    if jsonb_typeof(p_observation -> 'qr_image_url') = 'string' then
      v_qr := p_observation ->> 'qr_image_url';
      if length(v_qr) > 2048 or v_qr !~ '^https://[^[:space:]]+$' then
        raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
      end if;
    end if;
  end if;
  if p_observation ? 'expires_at' then
    if jsonb_typeof(p_observation -> 'expires_at') not in ('string', 'null') then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
    if jsonb_typeof(p_observation -> 'expires_at') = 'string' then
      begin
        v_expires := (p_observation ->> 'expires_at')::timestamptz;
      exception when others then
        raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
      end;
    end if;
  end if;

  select p.order_id into v_order_id from public.payments p where p.id = p_payment_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  select * into v_order from public.orders o where o.id = v_order_id for update;
  select * into v_payment from public.payments p where p.id = p_payment_id for update;
  if v_payment.method <> 'qris' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;

  if v_tx is not null then
    if v_payment.provider_transaction_id is not null
       and v_payment.provider_transaction_id <> v_tx then
      insert into private.payment_events (payment_id, source, provider_status, outcome)
        values (v_payment.id, v_source, v_provider_status, 'conflict');
      return jsonb_build_object(
        'applied', false, 'outcome', 'conflict', 'order', private.order_public_json(v_order)
      );
    end if;
    if exists (
      select 1 from public.payments p
      where p.provider_transaction_id = v_tx and p.id <> v_payment.id
    ) then
      insert into private.payment_events (payment_id, source, provider_status, outcome)
        values (v_payment.id, v_source, v_provider_status, 'conflict');
      return jsonb_build_object(
        'applied', false, 'outcome', 'conflict', 'order', private.order_public_json(v_order)
      );
    end if;
  end if;

  if v_target = 'pending'
     and coalesce(v_payment.provider_transaction_id, v_tx) is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;

  if v_payment.status in ('paid', 'cancelled', 'expired', 'failed') then
    v_outcome := case when v_payment.status = v_target then 'noop' else 'conflict' end;
    insert into private.payment_events (payment_id, source, provider_status, outcome)
      values (v_payment.id, v_source, v_provider_status, v_outcome);
    return jsonb_build_object(
      'applied', false, 'outcome', v_outcome, 'order', private.order_public_json(v_order)
    );
  end if;

  if v_target = 'pending' then
    v_new_qr := coalesce(v_payment.qr_image_url, v_qr);
    v_new_expires := coalesce(v_expires, v_payment.expires_at);
    if v_payment.status = 'creating' and (v_new_qr is null or v_new_expires is null) then
      v_outcome := case when v_new_qr is null then 'awaiting_qr' else 'awaiting_expiry' end;
      v_next_reconcile := now() + private.qris_backoff(false, v_payment.reconcile_attempts);
      if v_payment.cancel_requested_at is not null then
        v_next_reconcile := least(v_next_reconcile, now() + interval '30 seconds');
      end if;
      update public.payments set
        provider_transaction_id = coalesce(provider_transaction_id, v_tx),
        qr_image_url = coalesce(qr_image_url, v_qr),
        expires_at = coalesce(expires_at, v_expires),
        reconcile_attempts = reconcile_attempts + 1,
        next_reconcile_at = v_next_reconcile
      where id = v_payment.id;
      insert into private.payment_events (payment_id, source, provider_status, outcome)
        values (v_payment.id, v_source, v_provider_status, v_outcome);
      return jsonb_build_object(
        'applied', false, 'outcome', v_outcome, 'order', private.order_public_json(v_order)
      );
    end if;
    if v_payment.status = 'creating' then
      v_next_reconcile := now() + private.qris_backoff(true, 0);
      if v_payment.cancel_requested_at is not null then
        v_next_reconcile := least(v_next_reconcile, now() + interval '30 seconds');
      end if;
      update public.payments set
        status = 'pending',
        provider_transaction_id = coalesce(provider_transaction_id, v_tx),
        qr_image_url = v_new_qr,
        expires_at = v_new_expires,
        reconcile_attempts = 0,
        next_reconcile_at = v_next_reconcile
      where id = v_payment.id;
      v_outcome := 'pending';
    else
      v_next_reconcile := now()
        + private.qris_backoff(true, v_payment.reconcile_attempts + 1);
      if v_payment.cancel_requested_at is not null then
        v_next_reconcile := least(v_next_reconcile, now() + interval '30 seconds');
      end if;
      update public.payments set
        provider_transaction_id = coalesce(provider_transaction_id, v_tx),
        qr_image_url = v_new_qr,
        expires_at = v_new_expires,
        reconcile_attempts = v_payment.reconcile_attempts + 1,
        next_reconcile_at = v_next_reconcile
      where id = v_payment.id;
      v_outcome := 'pending';
    end if;
    insert into private.payment_events (payment_id, source, provider_status, outcome)
      values (v_payment.id, v_source, v_provider_status, v_outcome);
    return jsonb_build_object(
      'applied', true, 'outcome', v_outcome, 'order', private.order_public_json(v_order)
    );
  end if;

  v_paid_at := case when v_target = 'paid' then now() else null end;
  update public.payments set
    status = v_target,
    provider_transaction_id = coalesce(provider_transaction_id, v_tx),
    paid_at = v_paid_at,
    expires_at = coalesce(expires_at, v_expires),
    next_reconcile_at = null
  where id = v_payment.id
  returning * into v_payment_updated;

  if v_target = 'paid' then
    update public.orders set
      status = 'lunas',
      paid_at = v_paid_at
    where id = v_order.id
    returning * into v_order_updated;
    perform private.finalize_order_payment(v_order_updated, v_paid_at);
  elsif v_target = 'expired' then
    update public.orders set status = 'kedaluwarsa'
      where id = v_order.id
      returning * into v_order_updated;
  else
    v_reason := coalesce(
      nullif(btrim(v_payment.cancel_reason), ''),
      case when v_provider_status = 'failure'
        then 'Pembayaran QRIS gagal diproses.'
        else 'Pembayaran QRIS dibatalkan oleh gateway.'
      end
    );
    update public.orders set
      status = 'dibatalkan',
      cancelled_at = now(),
      cancelled_by = v_payment.cancel_requested_by,
      cancellation_reason = v_reason
    where id = v_order.id
    returning * into v_order_updated;
  end if;

  insert into private.payment_events (payment_id, source, provider_status, outcome)
    values (v_payment.id, v_source, v_provider_status, v_target::text);
  return jsonb_build_object(
    'applied', true, 'outcome', v_target::text, 'order', private.order_public_json(v_order_updated)
  );
end;
$$;

create function public.record_qris_failure(
  p_payment_id uuid,
  p_source text,
  p_outcome text,
  p_final boolean
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order_id uuid;
  v_payment public.payments;
  v_order public.orders;
  v_order_updated public.orders;
  v_outcome text;
begin
  if p_payment_id is null or p_source is null or p_outcome is null or p_final is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_source not in ('charge', 'reconcile', 'cancel') then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if p_final then
    if p_source not in ('charge', 'reconcile') or p_outcome <> 'rejected' then
      raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
    end if;
  elsif p_outcome not in (
    'timeout', 'network_error', 'gateway_error', 'invalid_response', 'config_error'
  ) then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;

  select p.order_id into v_order_id from public.payments p where p.id = p_payment_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  select * into v_order from public.orders o where o.id = v_order_id for update;
  select * into v_payment from public.payments p where p.id = p_payment_id for update;
  if v_payment.method <> 'qris' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;

  if p_final then
    if v_payment.status = 'creating' then
      update public.payments set
        status = 'failed',
        next_reconcile_at = null,
        reconcile_attempts = reconcile_attempts + 1
      where id = v_payment.id;
      update public.orders set
        status = 'dibatalkan',
        cancelled_at = now(),
        cancelled_by = v_payment.cancel_requested_by,
        cancellation_reason = coalesce(
          nullif(btrim(v_payment.cancel_reason), ''),
          'Tagihan QRIS gagal dibuat.'
        )
      where id = v_order.id
      returning * into v_order_updated;
      insert into private.payment_events (payment_id, source, provider_status, outcome)
        values (v_payment.id, p_source, 'rejected', 'rejected');
      return jsonb_build_object(
        'applied', true, 'outcome', 'failed', 'order', private.order_public_json(v_order_updated)
      );
    end if;
    v_outcome := case when v_payment.status = 'failed' then 'noop' else 'conflict' end;
    insert into private.payment_events (payment_id, source, provider_status, outcome)
      values (v_payment.id, p_source, 'rejected', v_outcome);
    return jsonb_build_object(
      'applied', false, 'outcome', v_outcome, 'order', private.order_public_json(v_order)
    );
  end if;

  if v_payment.status in ('creating', 'pending') then
    update public.payments set
      reconcile_attempts = reconcile_attempts + 1,
      next_reconcile_at = least(
        now() + private.qris_backoff(v_payment.status = 'pending', v_payment.reconcile_attempts),
        case when v_payment.cancel_requested_at is not null
          then now() + interval '30 seconds'
          else 'infinity'::timestamptz
        end
      )
    where id = v_payment.id;
    insert into private.payment_events (payment_id, source, provider_status, outcome)
      values (v_payment.id, p_source, 'unavailable', p_outcome);
    return jsonb_build_object(
      'applied', true, 'outcome', p_outcome, 'order', private.order_public_json(v_order)
    );
  end if;

  insert into private.payment_events (payment_id, source, provider_status, outcome)
    values (v_payment.id, p_source, 'unavailable', 'ignored');
  return jsonb_build_object(
    'applied', false, 'outcome', 'ignored', 'order', private.order_public_json(v_order)
  );
end;
$$;

create function public.cancel_uncreated_qris_payment(p_payment_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order_id uuid;
  v_payment public.payments;
  v_order public.orders;
  v_order_updated public.orders;
  v_outcome text;
begin
  if p_payment_id is null then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  select p.order_id into v_order_id from public.payments p where p.id = p_payment_id;
  if not found then
    raise sqlstate 'PT404' using message = 'NOT_FOUND';
  end if;
  select * into v_order from public.orders o where o.id = v_order_id for update;
  select * into v_payment from public.payments p where p.id = p_payment_id for update;
  if v_payment.method <> 'qris' then
    raise sqlstate 'PT400' using message = 'VALIDATION_ERROR';
  end if;
  if v_payment.status = 'cancelled' then
    v_outcome := 'noop';
    insert into private.payment_events (payment_id, source, provider_status, outcome)
      values (v_payment.id, 'cancel', 'not_found', v_outcome);
    return jsonb_build_object(
      'applied', false, 'outcome', v_outcome, 'order', private.order_public_json(v_order)
    );
  end if;
  if v_payment.status <> 'creating' or v_payment.cancel_requested_at is null
     or v_payment.provider_transaction_id is not null then
    v_outcome := 'conflict';
    insert into private.payment_events (payment_id, source, provider_status, outcome)
      values (v_payment.id, 'cancel', 'not_found', v_outcome);
    return jsonb_build_object(
      'applied', false, 'outcome', v_outcome, 'order', private.order_public_json(v_order)
    );
  end if;

  update public.payments set
    status = 'cancelled',
    next_reconcile_at = null
  where id = v_payment.id;
  update public.orders set
    status = 'dibatalkan',
    cancelled_at = now(),
    cancelled_by = v_payment.cancel_requested_by,
    cancellation_reason = coalesce(
      nullif(btrim(v_payment.cancel_reason), ''),
      'Pembatalan QRIS.'
    )
  where id = v_order.id
  returning * into v_order_updated;
  insert into private.payment_events (payment_id, source, provider_status, outcome)
    values (v_payment.id, 'cancel', 'not_found', 'cancelled');
  return jsonb_build_object(
    'applied', true, 'outcome', 'cancelled', 'order', private.order_public_json(v_order_updated)
  );
end;
$$;

create function public.request_qris_cancellation(p_order_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  account public.staff_accounts;
  current public.orders;
  payment public.payments;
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
  if current.payment_method <> 'qris' then
    raise sqlstate 'PT409' using message = 'PAYMENT_METHOD_UNAVAILABLE';
  end if;
  if current.status <> 'menunggu_bayar' then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;
  select * into payment from public.payments p
    where p.business_id = account.business_id and p.order_id = current.id
    for update;
  if not found or payment.status not in ('creating', 'pending') then
    raise sqlstate 'PT409' using message = 'INVALID_STATUS_TRANSITION';
  end if;
  update public.payments set
    cancel_requested_at = coalesce(cancel_requested_at, now()),
    cancel_reason = coalesce(cancel_reason, v_reason),
    cancel_requested_by = coalesce(cancel_requested_by, account.user_id),
    next_reconcile_at = greatest(
      coalesce(next_reconcile_at, now()),
      now() + interval '30 seconds'
    )
  where id = payment.id;
  insert into private.payment_events (payment_id, source, provider_status, outcome)
    values (payment.id, 'cancel', payment.status::text, 'requested');
  return jsonb_build_object('order', private.order_detail_json(current));
end;
$$;

revoke all on function private.require_payment_method(uuid, text),
  private.create_order_core(uuid, public.order_type, uuid, uuid, text, jsonb),
  private.qris_context(public.payments),
  private.qris_backoff(boolean, integer)
  from public, anon, authenticated, service_role;

revoke all on function public.get_qris_payment_context(uuid),
  public.get_qris_payment_by_ref(text),
  public.claim_qris_creating_payment(uuid, integer),
  public.claim_qris_reconcile(integer, integer),
  public.apply_qris_status(uuid, jsonb),
  public.record_qris_failure(uuid, text, text, boolean),
  public.cancel_uncreated_qris_payment(uuid)
  from public, anon, authenticated;
grant execute on function public.get_qris_payment_context(uuid),
  public.get_qris_payment_by_ref(text),
  public.claim_qris_creating_payment(uuid, integer),
  public.claim_qris_reconcile(integer, integer),
  public.apply_qris_status(uuid, jsonb),
  public.record_qris_failure(uuid, text, text, boolean),
  public.cancel_uncreated_qris_payment(uuid)
  to service_role;

revoke all on function public.request_qris_cancellation(uuid, text) from public, anon;
grant execute on function public.request_qris_cancellation(uuid, text) to authenticated;

-- Scheduled reconciliation. On Supabase, pg_cron invokes the reconcile-qris
-- Edge Function through pg_net. The function URL and service key live in
-- Vault (multipos_functions_url, multipos_service_role_key) so no secret is
-- stored in migrations or SQL jobs. Without pg_cron/pg_net/Vault (minimal
-- local test database) this block is a no-op.
do $schedule$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute 'create extension if not exists pg_net with schema extensions';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'net' and p.proname = 'http_post'
  ) and exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'cron' and p.proname = 'schedule'
  ) and to_regclass('vault.decrypted_secrets') is not null then
    execute $fn$
      create or replace function private.enqueue_qris_reconcile() returns bigint
      language plpgsql security definer set search_path = ''
      as $body$
      declare
        v_url text;
        v_key text;
      begin
        select s.decrypted_secret into v_url
          from vault.decrypted_secrets s where s.name = 'multipos_functions_url';
        select s.decrypted_secret into v_key
          from vault.decrypted_secrets s where s.name = 'multipos_service_role_key';
        if v_url is null or btrim(v_url) = '' or v_key is null or btrim(v_key) = '' then
          return null;
        end if;
        return net.http_post(
          url := rtrim(v_url, '/') || '/reconcile-qris',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || v_key
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 45000
        );
      end;
      $body$;
      revoke all on function private.enqueue_qris_reconcile()
        from public, anon, authenticated, service_role;
    $fn$;
    perform cron.schedule(
      'multipos-reconcile-qris',
      '* * * * *',
      'select private.enqueue_qris_reconcile()'
    );
  end if;
end;
$schedule$;
