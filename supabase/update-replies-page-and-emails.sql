-- Update 2: replies page at /invitation/rsvps + an email for every new RSVP.
-- Run once in Supabase > SQL Editor > New query (safe to run again).
-- It needs the first setup (schema.sql) to have been run already.

-- 1. The list of people who may see replies (rsvp_admins) can now be managed
--    from the replies page itself, by anyone already on the list.
alter table public.rsvp_admins add column if not exists notify   boolean not null default true;  -- gets an email per RSVP
alter table public.rsvp_admins add column if not exists added_at timestamptz not null default now();
delete from public.rsvp_admins where email = 'CHANGE-ME@example.com';
update public.rsvp_admins set email = lower(btrim(email)) where email <> lower(btrim(email));
do $$ begin
  alter table public.rsvp_admins add constraint rsvp_admins_email_ok
    check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and email = lower(email));
exception when duplicate_object then null; when check_violation then null; end $$;

drop policy if exists "allowed people see the list" on public.rsvp_admins;
create policy "allowed people see the list" on public.rsvp_admins
  for select to authenticated using (public.is_rsvp_admin());
drop policy if exists "allowed people add people" on public.rsvp_admins;
create policy "allowed people add people" on public.rsvp_admins
  for insert to authenticated with check (public.is_rsvp_admin());
drop policy if exists "allowed people change email alerts" on public.rsvp_admins;
create policy "allowed people change email alerts" on public.rsvp_admins
  for update to authenticated using (public.is_rsvp_admin()) with check (public.is_rsvp_admin());
-- nobody can remove themselves, so the list can never lock everyone out
drop policy if exists "allowed people remove others" on public.rsvp_admins;
create policy "allowed people remove others" on public.rsvp_admins
  for delete to authenticated
  using (public.is_rsvp_admin() and lower(email) <> lower(coalesce(auth.jwt() ->> 'email', '')));

revoke all on public.rsvp_admins from anon;
grant select, insert, delete on public.rsvp_admins to authenticated;
grant update (notify) on public.rsvp_admins to authenticated;

-- Lets the page tell a signed-in person whether they are on the list.
grant execute on function public.is_rsvp_admin() to authenticated;

-- 2. India rule: an acceptance sent from India counts as DECLINED automatically.
--    The guest's own answer (attending, guest_count) is kept untouched.
--    override_attending lets the couple correct a single reply on the page:
--      null = automatic, true = count as accepted, false = count as declined.
alter table public.rsvps add column if not exists override_attending boolean;

-- What actually counts. Used by the replies page, the totals and the emails.
create or replace function public.rsvp_counts_as_attending(r public.rsvps)
returns boolean language sql immutable as $$
  select coalesce(r.override_attending, r.attending and r.region is distinct from 'India');
$$;
grant execute on function public.rsvp_counts_as_attending(public.rsvps) to authenticated, service_role;

drop policy if exists "couple can correct a reply" on public.rsvps;
create policy "couple can correct a reply" on public.rsvps
  for update to authenticated using (public.is_rsvp_admin()) with check (public.is_rsvp_admin());
grant update (override_attending) on public.rsvps to authenticated;

drop view if exists public.rsvp_summary;
create view public.rsvp_summary with (security_invoker = true) as
select
  r.region,
  count(*)                                                              as replies,
  count(*) filter (where public.rsvp_counts_as_attending(r))            as accepted,
  count(*) filter (where not public.rsvp_counts_as_attending(r))        as declined,
  count(*) filter (where r.attending and r.override_attending is null
                     and r.region = 'India')                            as declined_automatically,
  coalesce(sum(r.guest_count) filter (where public.rsvp_counts_as_attending(r)), 0) as guests_attending
from public.rsvps r
group by r.region;
revoke all on public.rsvp_summary from anon;
grant select on public.rsvp_summary to authenticated;

-- 3. Email for every new RSVP. The database asks the "rsvp-email" Edge Function
--    to send it; the function only ever emails about a reply that is
--    less than 10 minutes old and hasn't been emailed yet.
alter table public.rsvps add column if not exists emailed_at timestamptz;
create extension if not exists pg_net;

create or replace function public.rsvp_request_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform net.http_post(
      url     := 'https://libyuulvtkcduydcyxnp.supabase.co/functions/v1/rsvp-email',
      body    := jsonb_build_object('id', new.id),
      headers := '{"Content-Type":"application/json"}'::jsonb
    );
  exception when others then
    null;   -- an email problem must never stop a guest's RSVP from saving
  end;
  return new;
end $$;
revoke all on function public.rsvp_request_email() from public, anon, authenticated;

drop trigger if exists rsvp_email on public.rsvps;
create trigger rsvp_email after insert on public.rsvps
  for each row execute function public.rsvp_request_email();

-- 4. People who may see the replies page and get the emails.
-- >>> Put the sign-in emails here (lower case), then run this file. <<<
insert into public.rsvp_admins (email) values
  ('change-me@example.com')
on conflict (email) do nothing;
