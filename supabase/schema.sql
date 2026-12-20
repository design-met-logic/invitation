-- Wedding RSVP database: run once in Supabase > SQL Editor > New query.
-- Guests (the public "anon" key) can only ADD a reply. Nobody can read
-- replies except the email addresses listed in rsvp_admins, after signing
-- in on dashboard.html.

create table if not exists public.rsvps (
  id                   uuid primary key default gen_random_uuid(),
  created_at           timestamptz not null default now(),
  full_name            text not null check (char_length(btrim(full_name)) between 1 and 120),
  attending            boolean not null,
  -- total party size, INCLUDING the person replying; 0 when declining
  guest_count          smallint not null default 0,
  dietary_requirements text check (char_length(dietary_requirements) <= 500),
  message              text check (char_length(message) <= 2000),
  constraint rsvps_guest_count_ok check (
    (attending and guest_count between 1 and 20)
    or (not attending and guest_count = 0 and dietary_requirements is null)
  )
);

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
grant insert (full_name, attending, guest_count, dietary_requirements, message) on public.rsvps to anon;
grant select, delete on public.rsvps to authenticated;
grant insert (full_name, attending, guest_count, dietary_requirements, message) on public.rsvps to authenticated;

-- Totals for the dashboard (respects the rules above: only the couple sees numbers).
create or replace view public.rsvp_summary with (security_invoker = true) as
select
  count(*)                                              as replies,
  count(*) filter (where attending)                     as accepted,
  count(*) filter (where not attending)                 as declined,
  coalesce(sum(guest_count) filter (where attending), 0) as guests_attending
from public.rsvps;
revoke all on public.rsvp_summary from anon;
grant select on public.rsvp_summary to authenticated;

-- >>> Put the couple's sign-in emails here, then run this file. <<<
insert into public.rsvp_admins (email) values
  ('CHANGE-ME@example.com')
on conflict do nothing;
