-- Local fixtures only. Never use --include-seed on a hosted project.
do $$
declare
  fixture record;
  kantin uuid;
begin
  for fixture in
    select * from (values
      ('10000000-0000-4000-8000-000000000001'::uuid, 'kasir.kantin', 'Kasir Kantin'),
      ('10000000-0000-4000-8000-000000000002'::uuid, 'kasir.cafe', 'Kasir Cafe'),
      ('10000000-0000-4000-8000-000000000003'::uuid, 'staf.a', 'Staf A'),
      ('10000000-0000-4000-8000-000000000004'::uuid, 'staf.b', 'Staf B'),
      ('10000000-0000-4000-8000-000000000005'::uuid, 'baru', 'Kasir Baru')
    ) as fixtures(id, login, display_name)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', fixture.id, 'authenticated', 'authenticated',
      fixture.login || '@example.test', extensions.crypt('Multipos-local-1!', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('name', fixture.display_name),
      now(), now(), '', '', '', ''
    ) on conflict (id) do nothing;
    insert into auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
    values (fixture.id, fixture.id::text, 'email', jsonb_build_object(
      'sub', fixture.id, 'email', fixture.login || '@example.test', 'email_verified', true
    ), now(), now()) on conflict (provider_id, provider) do nothing;
  end loop;

  perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
  kantin := (public.onboard_business('Kantin Demo') #>> '{business,id}')::uuid;
  perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
  perform public.onboard_business('Cafe Demo', 'cafe');

  insert into public.outlets (id, business_id, name) values
    ('20000000-0000-4000-8000-000000000001', kantin, 'Warung A'),
    ('20000000-0000-4000-8000-000000000002', kantin, 'Warung B')
  on conflict (id) do nothing;
  insert into public.staff_accounts (user_id, business_id, role, outlet_id, name) values
    ('10000000-0000-4000-8000-000000000003', kantin, 'staf_outlet', '20000000-0000-4000-8000-000000000001', 'Staf A'),
    ('10000000-0000-4000-8000-000000000004', kantin, 'staf_outlet', '20000000-0000-4000-8000-000000000002', 'Staf B')
  on conflict (user_id) do nothing;
end;
$$;
