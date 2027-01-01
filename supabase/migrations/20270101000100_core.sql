create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create type public.business_kind as enum ('kantin', 'cafe');
create type public.staff_role as enum ('kasir', 'staf_outlet');
create type public.order_type as enum ('meja', 'walk_in');
create type public.order_status as enum ('menunggu_bayar', 'lunas', 'dibatalkan', 'kedaluwarsa');
create type public.payment_method as enum ('tunai', 'qris');
create type public.payment_status as enum ('creating', 'pending', 'paid', 'cancelled', 'expired', 'failed');
create type public.sub_order_status as enum ('masuk', 'diproses', 'siap', 'selesai', 'ditolak');
-- Maximal exact integer in a JavaScript number; no floating-point money.
create domain public.rupiah as bigint check (value between 0 and 9007199254740991);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  kind public.business_kind not null default 'kantin',
  created_at timestamptz not null default now()
);

create table public.outlets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text,
  address text,
  phone text,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index outlets_one_default on public.outlets (business_id) where is_default;

create table public.staff_accounts (
  user_id uuid primary key references auth.users,
  business_id uuid not null references public.businesses,
  role public.staff_role not null,
  outlet_id uuid,
  name text not null check (length(btrim(name)) between 1 and 120),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((role = 'kasir') = (outlet_id is null)),
  foreign key (business_id, outlet_id) references public.outlets (business_id, id),
  unique (business_id, user_id),
  unique (business_id, outlet_id)
);
create unique index staff_one_cashier on public.staff_accounts (business_id) where role = 'kasir';

create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  outlet_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  is_active boolean not null default true,
  foreign key (business_id, outlet_id) references public.outlets (business_id, id),
  unique (business_id, outlet_id, id)
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  outlet_id uuid not null,
  category_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text,
  price public.rupiah not null,
  image_path text,
  is_active boolean not null default true,
  is_available boolean not null default true,
  check (image_path ~ ('^' || business_id || '/' || outlet_id || '/[a-zA-Z0-9_-]+\.(jpe?g|png|webp)$')),
  foreign key (business_id, outlet_id, category_id) references public.menu_categories (business_id, outlet_id, id),
  unique (business_id, outlet_id, id)
);
create index menu_items_by_category on public.menu_items (business_id, outlet_id, category_id);

create table public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  label text not null check (btrim(label) <> ''),
  zone text,
  table_token text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  is_active boolean not null default true,
  unique (business_id, label),
  unique (business_id, id)
);

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  cashier_id uuid not null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_cash public.rupiah not null,
  expected_cash public.rupiah,
  actual_cash public.rupiah,
  difference bigint generated always as (actual_cash - expected_cash) stored,
  foreign key (business_id, cashier_id) references public.staff_accounts (business_id, user_id),
  unique (business_id, id),
  check (closed_at >= opened_at),
  check (num_nonnulls(closed_at, expected_cash, actual_cash) in (0, 3))
);
create unique index shifts_one_open on public.shifts (business_id) where closed_at is null;
create index shifts_history on public.shifts (business_id, opened_at desc);

create table public.order_counters (
  business_id uuid not null references public.businesses,
  order_date date not null,
  last_no integer not null check (last_no > 0),
  primary key (business_id, order_date)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  client_order_id uuid not null,
  order_date date not null default (now() at time zone 'Asia/Jakarta')::date,
  order_no integer not null check (order_no > 0),
  order_type public.order_type not null,
  table_id uuid,
  table_label text,
  payment_method public.payment_method not null,
  status public.order_status not null default 'menunggu_bayar',
  total public.rupiah not null check (total > 0),
  created_at timestamptz not null default now(),
  cashier_requested_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancellation_reason text,
  foreign key (business_id, table_id) references public.dining_tables (business_id, id),
  foreign key (business_id, cancelled_by) references public.staff_accounts (business_id, user_id),
  unique (business_id, id),
  unique (business_id, order_date, order_no),
  unique (business_id, client_order_id),
  unique (business_id, id, payment_method, total),
  check ((order_type = 'meja') = (table_id is not null)),
  check ((table_id is null) = (table_label is null)),
  check ((status = 'lunas') = (paid_at is not null)),
  check ((status = 'dibatalkan') = (cancelled_at is not null)),
  check (status <> 'dibatalkan' or coalesce(btrim(cancellation_reason), '') <> ''),
  check (status <> 'kedaluwarsa' or payment_method = 'qris'),
  check (cashier_requested_at is null or payment_method = 'tunai')
);
create index orders_queue on public.orders (business_id, status, payment_method, cashier_requested_at desc nulls last, created_at);
create index orders_by_number on public.orders (business_id, order_no, order_date desc);
create index orders_sales on public.orders (business_id, paid_at) where paid_at is not null;

create table private.payment_connections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  provider text not null default 'midtrans',
  environment text not null check (environment in ('sandbox', 'production')),
  merchant_id text not null,
  secret_ref text not null, -- Name of a server secret, never the key itself.
  is_active boolean not null default false,
  unique (business_id, id)
);
create unique index one_live_connection on private.payment_connections (business_id) where is_active;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  order_id uuid not null unique,
  shift_id uuid not null,
  method public.payment_method not null,
  amount public.rupiah not null,
  status public.payment_status not null,
  connection_id uuid,
  provider_ref text unique,
  provider_transaction_id text unique,
  qr_image_url text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  expires_at timestamptz,
  cancel_requested_at timestamptz,
  next_reconcile_at timestamptz,
  foreign key (business_id, order_id, method, amount) references public.orders (business_id, id, payment_method, total),
  foreign key (business_id, shift_id) references public.shifts (business_id, id),
  foreign key (business_id, connection_id) references private.payment_connections (business_id, id),
  check ((status = 'paid') = (paid_at is not null)),
  check ((method = 'qris') = (connection_id is not null)),
  check ((method = 'qris') = (provider_ref is not null)),
  check (method <> 'tunai' or status = 'paid')
);
create index payments_shift on public.payments (business_id, shift_id);
create index payments_received on public.payments (business_id, paid_at) where status = 'paid';
create index payments_reconcile on public.payments (next_reconcile_at) where next_reconcile_at is not null;

create table public.sub_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  order_id uuid not null,
  outlet_id uuid not null,
  outlet_name text not null,
  order_date date not null,
  order_no integer not null check (order_no > 0),
  order_type public.order_type not null,
  table_label text,
  status public.sub_order_status not null default 'masuk',
  total public.rupiah not null,
  rejection_reason text,
  paid_at timestamptz not null,
  updated_at timestamptz not null default now(),
  unique (order_id, outlet_id),
  unique (business_id, order_id, outlet_id, id),
  foreign key (business_id, order_id) references public.orders (business_id, id),
  foreign key (business_id, outlet_id) references public.outlets (business_id, id),
  check ((status = 'ditolak') = (rejection_reason is not null)),
  check (btrim(rejection_reason) <> '')
);
create index sub_orders_queue on public.sub_orders (business_id, outlet_id, status, paid_at desc);
create index sub_orders_history on public.sub_orders (business_id, outlet_id, paid_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  order_id uuid not null,
  outlet_id uuid not null,
  menu_item_id uuid not null,
  sub_order_id uuid,
  name text not null,
  outlet_name text not null,
  unit_price public.rupiah not null,
  qty integer not null check (qty between 1 and 99),
  subtotal public.rupiah generated always as (unit_price * qty) stored,
  unique (order_id, menu_item_id),
  foreign key (business_id, order_id) references public.orders (business_id, id),
  foreign key (business_id, outlet_id, menu_item_id) references public.menu_items (business_id, outlet_id, id),
  foreign key (business_id, order_id, outlet_id, sub_order_id) references public.sub_orders (business_id, order_id, outlet_id, id)
);
create index order_items_outlet on public.order_items (business_id, outlet_id, sub_order_id);

create table private.order_access (
  order_id uuid primary key references public.orders,
  order_token text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  realtime_topic text not null unique default 'order-watch:' || encode(extensions.gen_random_bytes(32), 'hex')
);

create table private.payment_events (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments,
  source text not null check (source in ('charge', 'webhook', 'reconcile', 'cancel')),
  provider_status text not null,
  received_at timestamptz not null default now(),
  outcome text not null
);
create index payment_events_history on private.payment_events (payment_id, received_at desc);

-- Even when the remote project's default grants differ, start closed.
do $$
declare
  relation regclass;
begin
  foreach relation in array array[
    'public.businesses', 'public.outlets', 'public.staff_accounts', 'public.menu_categories',
    'public.menu_items', 'public.dining_tables', 'public.shifts', 'public.order_counters',
    'public.orders', 'public.payments', 'public.order_items', 'public.sub_orders',
    'private.payment_connections', 'private.payment_events', 'private.order_access'
  ]::regclass[] loop
    execute format('alter table %s enable row level security', relation);
    execute format('revoke all on table %s from public, anon, authenticated', relation);
  end loop;
end;
$$;
