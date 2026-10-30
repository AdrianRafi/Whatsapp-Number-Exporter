-- Lead Exporter: full setup (license system + live settings + user list)
-- Supabase → SQL Editor → New query → paste this whole file → Run


create extension if not exists pgcrypto with schema extensions;

-- Random key like ABCD-EF23-GH45-JK67 (no confusing letters like O/0, I/1)
create or replace function public.gen_license_key()
returns text language plpgsql volatile
set search_path = public, extensions
as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := extensions.gen_random_bytes(16);
  k text := '';
  i int;
begin
  for i in 0..15 loop
    k := k || substr(chars, (get_byte(b, i) % 32) + 1, 1);
    if i % 4 = 3 and i < 15 then k := k || '-'; end if;
  end loop;
  return k;
end $$;

create table if not exists public.licenses (
  id uuid primary key default gen_random_uuid(),
  license_key text unique not null default public.gen_license_key(),
  customer_name text,
  customer_phone text,
  plan text not null default 'lifetime',
  max_devices int not null default 1 check (max_devices between 1 and 50),
  status text not null default 'active' check (status in ('active', 'blocked')),
  payment_ref text,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.activations (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.licenses(id) on delete cascade,
  device_id text not null,
  device_label text,
  activated_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (license_id, device_id)
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.licenses enable row level security;
alter table public.activations enable row level security;
alter table public.admins enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

drop policy if exists "admin all licenses" on public.licenses;
create policy "admin all licenses" on public.licenses
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin all activations" on public.activations;
create policy "admin all activations" on public.activations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "see own admin row" on public.admins;
create policy "see own admin row" on public.admins
  for select to authenticated using (user_id = auth.uid());

-- Called by the extension. Customers can only check/activate a key; they can never read the tables.
create or replace function public.activate_license(p_key text, p_device text, p_label text default null)
returns json language plpgsql security definer
set search_path = public
as $$
declare
  lic public.licenses;
  used int;
begin
  if p_key is null or p_device is null or length(p_device) < 8 or length(p_device) > 100 then
    return json_build_object('ok', false, 'code', 'bad_request');
  end if;

  select * into lic from public.licenses
   where license_key = upper(trim(p_key))
   for update;
  if not found then
    return json_build_object('ok', false, 'code', 'not_found');
  end if;
  if lic.status <> 'active' then
    return json_build_object('ok', false, 'code', 'blocked');
  end if;

  update public.activations set last_seen = now()
   where license_id = lic.id and device_id = p_device;
  if not found then
    select count(*) into used from public.activations where license_id = lic.id;
    if used >= lic.max_devices then
      return json_build_object('ok', false, 'code', 'device_limit', 'max', lic.max_devices);
    end if;
    insert into public.activations (license_id, device_id, device_label)
    values (lic.id, p_device, left(p_label, 80));
  end if;

  return json_build_object('ok', true, 'plan', lic.plan, 'customer', lic.customer_name);
end $$;

-- Lets a customer free their own device slot (e.g. moving to a new PC)
create or replace function public.deactivate_license(p_key text, p_device text)
returns json language plpgsql security definer
set search_path = public
as $$
begin
  delete from public.activations a
   using public.licenses l
   where a.license_id = l.id and l.license_key = upper(trim(p_key)) and a.device_id = p_device;
  return json_build_object('ok', true);
end $$;

revoke all on function public.activate_license(text, text, text) from public;
revoke all on function public.deactivate_license(text, text) from public;
grant execute on function public.activate_license(text, text, text) to anon, authenticated;
grant execute on function public.deactivate_license(text, text) to anon, authenticated;
revoke all on function public.gen_license_key() from public, anon;
grant execute on function public.gen_license_key() to authenticated;


create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id, data) values (1, jsonb_build_object(
  'free_export_limit', 50,
  'buy_link', '',
  'notice', '',
  'notice_type', 'info',
  'latest_version', '2.0.0',
  'min_version', '',
  'update_message', '',
  'premium_only', jsonb_build_object('groups', false, 'audience', false, 'chart', false),
  'plans', jsonb_build_array(
    jsonb_build_object('name', 'Single', 'devices', 1, 'price', ''),
    jsonb_build_object('name', 'Agency', 'devices', 5, 'price', '')
  )
))
on conflict (id) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists "admin all settings" on public.app_settings;
create policy "admin all settings" on public.app_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- The extension reads settings through this function only (read-only, no table access)
create or replace function public.get_app_settings()
returns jsonb language sql stable security definer
set search_path = public
as $$ select coalesce((select data from public.app_settings where id = 1), '{}'::jsonb) $$;

revoke all on function public.get_app_settings() from public;
grant execute on function public.get_app_settings() to anon, authenticated;


create table if not exists public.installs (
  id uuid primary key default gen_random_uuid(),
  device_id text not null,
  wa_number text not null default '',
  version text,
  device_label text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (device_id, wa_number)
);

alter table public.installs enable row level security;

drop policy if exists "admin all installs" on public.installs;
create policy "admin all installs" on public.installs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Called by the extension (after the user agrees on first run). Write-only for customers.
create or replace function public.register_install(p_device text, p_number text, p_version text default null, p_label text default null)
returns json language plpgsql security definer
set search_path = public
as $$
declare num text := left(regexp_replace(coalesce(p_number, ''), '\D', '', 'g'), 20);
begin
  if p_device is null or length(p_device) < 8 or length(p_device) > 100 then
    return json_build_object('ok', false);
  end if;
  insert into public.installs (device_id, wa_number, version, device_label)
  values (p_device, num, left(p_version, 20), left(p_label, 80))
  on conflict (device_id, wa_number) do update
    set last_seen = now(), version = excluded.version, device_label = excluded.device_label;
  return json_build_object('ok', true);
end $$;

revoke all on function public.register_install(text, text, text, text) from public;
grant execute on function public.register_install(text, text, text, text) to anon, authenticated;
