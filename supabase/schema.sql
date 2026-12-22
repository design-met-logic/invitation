-- Wedding RSVP database: run once in Supabase > SQL Editor > New query.
-- Guests (the public "anon" key) can only ADD a reply. Nobody can read
-- replies except the email addresses listed in rsvp_admins, after signing
-- in (on the couple's private replies page, which is not part of the website).

create table if not exists public.rsvps (
  id                   uuid primary key default gen_random_uuid(),
  created_at           timestamptz not null default now(),
  full_name            text not null check (char_length(btrim(full_name)) between 1 and 120),
  attending            boolean not null,
  -- total party size, INCLUDING the person replying; 0 when declining
  guest_count          smallint not null default 0,
  dietary_requirements text check (char_length(dietary_requirements) <= 500),
  message              text check (char_length(message) <= 2000),
  -- the guest's device time zone (e.g. "Asia/Kolkata"), sent by the page; used for the region
  time_zone            text check (char_length(time_zone) <= 64),
  constraint rsvps_guest_count_ok check (
    (attending and guest_count between 1 and 20)
    or (not attending and guest_count = 0 and dietary_requirements is null)
  )
);

-- Region, worked out by the database from the device time zone, so it can't be faked
-- into anything other than these three values: India, USA, Other.
-- (Safe to re-run on an existing table: these only add what is missing.)
alter table public.rsvps add column if not exists time_zone text check (char_length(time_zone) <= 64);
alter table public.rsvps add column if not exists region text generated always as (
  case
    when time_zone ~ '^Asia/(Kolkata|Calcutta)$' then 'India'
    when time_zone ~ '^(America/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Menominee|Indianapolis|Louisville|Fort_Wayne|Knox_IN|Shiprock|Indiana/[A-Za-z_]+|Kentucky/[A-Za-z_]+|North_Dakota/[A-Za-z_]+)|Pacific/Honolulu|US/[A-Za-z_-]+|Navajo)$' then 'USA'
    else 'Other'
  end
) stored;

-- Who may read replies (the couple). Add your own sign-in emails below.
create table if not exists public.rsvp_admins (email text primary key);
alter table public.rsvp_admins enable row level security;   -- no policies: unreadable via the API

create or replace function public.is_rsvp_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.rsvp_admins a
                 where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.is_rsvp_admin() from public;
grant execute on function public.is_rsvp_admin() to anon, authenticated;

alter table public.rsvps enable row level security;

drop policy if exists "guests can send a reply" on public.rsvps;
create policy "guests can send a reply" on public.rsvps
  for insert to anon, authenticated with check (true);

drop policy if exists "couple can read replies" on public.rsvps;
create policy "couple can read replies" on public.rsvps
  for select to authenticated using (public.is_rsvp_admin());

drop policy if exists "couple can remove replies" on public.rsvps;
create policy "couple can remove replies" on public.rsvps
  for delete to authenticated using (public.is_rsvp_admin());

-- Belt and braces: the public key can insert only, never read, edit or delete.
revoke all on public.rsvps from anon;
grant insert (full_name, attending, guest_count, dietary_requirements, message, time_zone) on public.rsvps to anon;
grant select, delete on public.rsvps to authenticated;
grant insert (full_name, attending, guest_count, dietary_requirements, message, time_zone) on public.rsvps to authenticated;

-- Totals for the couple, one row per region (India, USA, Other).
-- Respects the rules above: only the couple sees numbers.
drop view if exists public.rsvp_summary;
create view public.rsvp_summary with (security_invoker = true) as
select
  region,
  count(*)                                              as replies,
  count(*) filter (where attending)                     as accepted,
  count(*) filter (where not attending)                 as declined,
  coalesce(sum(guest_count) filter (where attending), 0) as guests_attending
from public.rsvps
group by region;
revoke all on public.rsvp_summary from anon;
grant select on public.rsvp_summary to authenticated;

-- >>> Put the couple's sign-in emails here, then run this file. <<<
insert into public.rsvp_admins (email) values
  ('CHANGE-ME@example.com')
on conflict do nothing;

-- Later additions (replies page at /invitation/rsvps, email per RSVP) are in
-- update-replies-page-and-emails.sql: run it after this file.
