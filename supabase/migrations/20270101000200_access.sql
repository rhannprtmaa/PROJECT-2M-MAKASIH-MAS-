-- Read the current membership from the database, including for JWTs issued
-- before an account was disabled. Do not use editable user_metadata for roles.
create function private.active_account() returns public.staff_accounts
language sql stable security definer set search_path = ''
as $$
  select s
  from public.staff_accounts s
  join auth.users u on u.id = s.user_id
  where s.user_id = auth.uid() and s.is_active
    and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
$$;

create function private.cashier_business_id() returns uuid
language sql stable security invoker set search_path = ''
as $$
  select s.business_id from private.active_account() s where s.role = 'kasir'
$$;

grant usage on schema private to authenticated;
revoke all on function private.active_account(), private.cashier_business_id() from public, anon, authenticated;
grant execute on function private.active_account(), private.cashier_business_id() to authenticated;

-- Keep counters, credentials, order capabilities and gateway events server-only.
-- No client receives direct write privileges on application tables.
grant select on public.businesses, public.staff_accounts, public.outlets, public.menu_categories,
  public.menu_items, public.dining_tables, public.shifts, public.orders, public.order_items,
  public.payments, public.sub_orders to authenticated;

create policy business_read on public.businesses for select to authenticated
  using (id = (select (private.active_account()).business_id));

create policy account_read on public.staff_accounts for select to authenticated
  using (business_id = (select private.cashier_business_id())
      or user_id = (select (private.active_account()).user_id));

create policy outlet_read on public.outlets for select to authenticated
  using (business_id = (select private.cashier_business_id())
      or id = (select (private.active_account()).outlet_id));

create policy category_read on public.menu_categories for select to authenticated
  using (business_id = (select private.cashier_business_id())
      or outlet_id = (select (private.active_account()).outlet_id));

create policy menu_read on public.menu_items for select to authenticated
  using (business_id = (select private.cashier_business_id())
      or outlet_id = (select (private.active_account()).outlet_id));

create policy sub_order_read on public.sub_orders for select to authenticated
  using (business_id = (select private.cashier_business_id())
      or outlet_id = (select (private.active_account()).outlet_id));

create policy order_item_read on public.order_items for select to authenticated
  using (business_id = (select private.cashier_business_id())
      or (sub_order_id is not null and outlet_id = (select (private.active_account()).outlet_id)));

create policy dining_table_read on public.dining_tables for select to authenticated
  using (business_id = (select private.cashier_business_id()));
create policy shift_read on public.shifts for select to authenticated
  using (business_id = (select private.cashier_business_id()));
create policy order_read on public.orders for select to authenticated
  using (business_id = (select private.cashier_business_id()));
create policy payment_read on public.payments for select to authenticated
  using (business_id = (select private.cashier_business_id()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-images', 'menu-images', true, 2000000, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create function private.can_manage_image(path text) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1 from public.outlets o
    where o.business_id = (select private.cashier_business_id())
      and path ~ ('^' || o.business_id || '/' || o.id || '/[a-zA-Z0-9_-]+\.(jpe?g|png|webp)$')
  )
$$;
revoke all on function private.can_manage_image(text) from public, anon, authenticated;
grant execute on function private.can_manage_image(text) to authenticated;

-- The public URL serves the image, while listing and deleting objects require
-- membership. No overwrite: use a new filename for each upload.
create policy menu_image_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-images' and private.can_manage_image(name));
create policy menu_image_select on storage.objects for select to authenticated
  using (bucket_id = 'menu-images' and private.can_manage_image(name));
create policy menu_image_delete on storage.objects for delete to authenticated
  using (bucket_id = 'menu-images' and private.can_manage_image(name));
