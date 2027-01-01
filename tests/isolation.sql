-- Run after the local seed. Includes privileged fixtures, then exercises RLS
-- using an actual authenticated role. No test data survives this transaction.
begin;
set local plpgsql.check_asserts = on;

do $$
declare
  kantin uuid := (select business_id from public.staff_accounts where user_id = '10000000-0000-4000-8000-000000000001');
  cafe uuid := (select business_id from public.staff_accounts where user_id = '10000000-0000-4000-8000-000000000002');
  outlet_a uuid := '20000000-0000-4000-8000-000000000001';
  outlet_b uuid := '20000000-0000-4000-8000-000000000002';
  shift uuid;
  category uuid;
  item uuid;
  parent_order uuid;
  sub_order uuid;
  outlet uuid;
  rel regclass;
  func regprocedure;
  v_token text;
  resolved jsonb;
begin
  assert kantin <> cafe, 'Missing or overlapping fixtures';
  foreach rel in array array[
    'public.businesses', 'public.outlets', 'public.staff_accounts', 'public.menu_categories',
    'public.menu_items', 'public.dining_tables', 'public.shifts', 'public.order_counters',
    'public.orders', 'public.payments', 'public.order_items', 'public.sub_orders',
    'private.payment_connections', 'private.payment_events', 'private.order_access'
  ]::regclass[] loop
    assert (select relrowsecurity from pg_class where oid = rel), 'Missing RLS: ' || rel;
    assert not has_table_privilege('anon', rel, 'select,insert,update,delete'), 'Anon grant: ' || rel;
    assert not has_table_privilege('authenticated', rel, 'insert,update,delete'), 'Write grant: ' || rel;
  end loop;
  assert not has_function_privilege('anon', 'public.onboard_business(text,text)', 'execute');
  assert not has_table_privilege('authenticated', 'private.order_access', 'select');
  assert not has_table_privilege('authenticated', 'private.payment_connections', 'select');
  assert not has_table_privilege('authenticated', 'private.payment_events', 'select');
  assert not has_function_privilege('authenticated', 'private.require_account()'::regprocedure, 'execute');
  assert not has_function_privilege('authenticated', 'private.require_cashier()'::regprocedure, 'execute');
  foreach func in array array[
    'public.list_outlets(integer,integer)'::regprocedure,
    'public.create_outlet(jsonb)'::regprocedure,
    'public.update_outlet(uuid,jsonb)'::regprocedure,
    'public.list_categories(uuid,integer,integer)'::regprocedure,
    'public.create_category(uuid,jsonb)'::regprocedure,
    'public.update_category(uuid,jsonb)'::regprocedure,
    'public.list_menu_items(uuid,integer,integer)'::regprocedure,
    'public.create_menu_item(uuid,jsonb)'::regprocedure,
    'public.update_menu_item(uuid,jsonb)'::regprocedure,
    'public.set_menu_availability(uuid,boolean)'::regprocedure,
    'public.list_tables(integer,integer)'::regprocedure,
    'public.create_table(jsonb)'::regprocedure,
    'public.update_table(uuid,jsonb)'::regprocedure,
    'public.rotate_table_token(uuid)'::regprocedure,
    'public.list_staff(integer,integer)'::regprocedure,
    'public.prepare_staff_create(uuid,text)'::regprocedure,
    'public.link_staff_account(uuid,text,text,uuid)'::regprocedure,
    'public.staff_target(uuid)'::regprocedure,
    'public.set_staff_active(uuid,boolean)'::regprocedure
  ]::regprocedure[] loop
    assert not has_function_privilege('anon', func, 'execute'), 'Anon execute: ' || func;
    assert has_function_privilege('authenticated', func, 'execute'), 'Missing execute: ' || func;
  end loop;
  assert has_function_privilege('anon', 'public.resolve_menu(text)'::regprocedure, 'execute');
  assert has_function_privilege('authenticated', 'public.resolve_menu(text)'::regprocedure, 'execute');
  assert exists (select 1 from storage.buckets where id = 'menu-images' and public
    and file_size_limit = 2000000 and allowed_mime_types = array['image/jpeg','image/png','image/webp']);

  begin
    insert into public.outlets (business_id, name, is_default) values (kantin, 'Second default', true);
    raise exception 'Duplicate default outlet accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into public.menu_categories (business_id, outlet_id, name) values (cafe, outlet_a, 'Cross business');
    raise exception 'Cross-business outlet accepted';
  exception when foreign_key_violation then null;
  end;

  insert into private.payment_connections (business_id, environment, merchant_id, secret_ref, is_active)
    values (cafe, 'sandbox', 'test', 'TEST_REF', true);
  insert into public.shifts (business_id, cashier_id, opening_cash)
    values (kantin, '10000000-0000-4000-8000-000000000001', 50000) returning id into shift;
  begin
    insert into public.shifts (business_id, cashier_id, opening_cash)
      values (kantin, '10000000-0000-4000-8000-000000000001', 0);
    raise exception 'Multiple open shifts accepted';
  exception when unique_violation then null;
  end;
  insert into public.orders (business_id, client_order_id, order_no, order_type, payment_method, status, total, paid_at)
    values (kantin, gen_random_uuid(), 900001, 'walk_in', 'tunai', 'lunas', 20000, now()) returning id into parent_order;
  begin
    insert into public.payments (business_id, order_id, shift_id, method, status, amount, paid_at)
      values (kantin, parent_order, shift, 'tunai', 'paid', 1, now());
    raise exception 'Incorrect payment total accepted';
  exception when foreign_key_violation then null;
  end;
  insert into public.payments (business_id, order_id, shift_id, method, status, amount, paid_at)
    values (kantin, parent_order, shift, 'tunai', 'paid', 20000, now());
  foreach outlet in array array[outlet_a, outlet_b] loop
    insert into public.menu_categories (business_id, outlet_id, name) values (kantin, outlet, 'Test')
      returning id into category;
    insert into public.menu_items (business_id, outlet_id, category_id, name, price)
      values (kantin, outlet, category, 'Test', 10000) returning id into item;
    insert into public.sub_orders (business_id, order_id, outlet_id, outlet_name, order_date, order_no, order_type, total, paid_at)
      values (kantin, parent_order, outlet, 'Test', current_date, 900001, 'walk_in', 10000, now()) returning id into sub_order;
    insert into public.order_items (business_id, order_id, outlet_id, menu_item_id, sub_order_id, name, outlet_name, unit_price, qty)
      values (kantin, parent_order, outlet, item, sub_order, 'Test', 'Test', 10000, 1);
  end loop;
  begin
    update public.order_items set sub_order_id = sub_order where order_id = parent_order and outlet_id = outlet_a;
    raise exception 'Item attached to another outlet';
  exception when foreign_key_violation then null;
  end;

  insert into public.dining_tables (business_id, label) values (kantin, 'Meja Isolasi')
    returning table_token into v_token;
  resolved := public.resolve_menu(v_token);
  assert (resolved #>> '{business,id}')::uuid = kantin, 'Resolve wrong business';
  assert resolved -> 'payment_methods' = '["tunai"]'::jsonb, 'Kantin methods mismatch';
  assert jsonb_array_length(resolved -> 'outlets') = 2, 'Expected outlets with menu';
  assert not exists (
    select 1 from jsonb_path_query(resolved, '$.outlets[*].categories[*].items[*]') menu_item
    where menu_item ->> 'name' <> 'Test'
  ), 'Resolve leaked hidden item';

  select id into outlet from public.outlets where business_id = cafe and is_default;
  insert into public.menu_categories (business_id, outlet_id, name) values (cafe, outlet, 'Cafe')
    returning id into category;
  insert into public.menu_items (business_id, outlet_id, category_id, name, price)
    values (cafe, outlet, category, 'Kopi', 12000) returning id into item;
  insert into public.dining_tables (business_id, label) values (cafe, 'Meja Cafe')
    returning table_token into v_token;
  resolved := public.resolve_menu(v_token);
  assert resolved -> 'payment_methods' = '["qris"]'::jsonb, 'Cafe methods mismatch';
  update public.menu_items set is_available = false where id = item;
  resolved := public.resolve_menu(v_token);
  assert jsonb_array_length(resolved -> 'outlets') = 0, 'Unavailable item shown';
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
do $$
declare
  business uuid := private.cashier_business_id();
begin
  assert (select count(*) from public.sub_orders where order_no = 900001) = 2;
  assert (select sum(subtotal) from public.order_items i join public.orders o on i.order_id = o.id
          where o.order_no = 900001) = 20000;
  assert (public.get_me() -> 'payment_methods') = '["tunai"]'::jsonb;
  assert private.can_manage_image(business || '/20000000-0000-4000-8000-000000000001/example.jpg');
  assert not private.can_manage_image(business || '/20000000-0000-4000-8000-000000000001/../example.jpg');
  assert not private.can_manage_image(business || '/20000000-0000-4000-8000-000000000001/example.svg');
end;
$$;

set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
do $$
begin
  assert (public.get_me() -> 'payment_methods') = '["qris"]'::jsonb;
  assert not exists (select 1 from public.orders where order_no = 900001);
  assert not exists (select 1 from public.sub_orders where order_no = 900001);
  assert not private.can_manage_image(private.cashier_business_id() || '/20000000-0000-4000-8000-000000000001/example.jpg');
end;
$$;

set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000003';
do $$
declare
  item_a uuid;
  item_b uuid;
begin
  assert (select count(*) from public.sub_orders where order_no = 900001) = 1;
  assert not exists (select 1 from public.order_items where outlet_id <> '20000000-0000-4000-8000-000000000001');
  assert exists (select 1 from public.order_items where outlet_id = '20000000-0000-4000-8000-000000000001');
  assert not exists (select 1 from public.orders);
  assert not exists (select 1 from public.payments);
  assert not exists (select 1 from public.shifts);
  assert not private.can_manage_image((private.active_account()).business_id || '/20000000-0000-4000-8000-000000000001/example.jpg');
  select id into item_a from public.menu_items where outlet_id = '20000000-0000-4000-8000-000000000001' limit 1;
  select id into item_b from public.menu_items where outlet_id = '20000000-0000-4000-8000-000000000002' limit 1;
  assert (public.set_menu_availability(item_a, false) ->> 'is_available')::boolean = false;
  begin
    perform public.set_menu_availability(item_b, false);
    raise exception 'Staff changed another outlet availability';
  exception when sqlstate 'PT404' then null;
  end;
  begin
    perform public.update_menu_item(item_a, '{"price":1}'::jsonb);
    raise exception 'Staff changed menu price';
  exception when sqlstate 'PT403' then null;
  end;
  begin
    perform public.list_outlets(25, 0);
    raise exception 'Staff listed outlets';
  exception when sqlstate 'PT403' then null;
  end;
end;
$$;

-- A previously issued JWT must lose access immediately upon deactivation.
reset role;
update public.staff_accounts set is_active = false where user_id = auth.uid();
set local role authenticated;
do $$
begin
  assert not exists (select 1 from public.staff_accounts);
  assert not exists (select 1 from public.outlets);
  assert not exists (select 1 from public.sub_orders);
  begin
    perform public.get_me();
    raise exception 'Inactive profile accepted';
  exception when sqlstate 'PT403' then null;
  end;
  begin
    perform public.onboard_business('Another business');
    raise exception 'Inactive user onboarded';
  exception when sqlstate 'PT403' then null;
  end;
end;
$$;
reset role;

-- A login without a verified email cannot create a business via direct RPC.
insert into auth.users (id, email, email_confirmed_at, is_anonymous)
values ('10000000-0000-4000-8000-000000000099', 'unverified@example.test', null, false);
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000099';
set local role authenticated;
do $$
begin
  begin
    perform public.onboard_business('Unverified');
    raise exception 'Unverified email was accepted';
  exception when sqlstate 'PT403' then null;
  end;
end;
$$;
rollback;
