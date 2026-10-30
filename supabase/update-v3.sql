-- Lead Exporter v3: user list (who uses the extension, free or paid)
-- Supabase → SQL Editor → New query → paste this whole file → Run  (safe to run twice)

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
