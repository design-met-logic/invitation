-- Update 3: security tightening + "only the latest reply counts" (2026-12-22).
-- Run once in Supabase > SQL Editor > New query (safe to run again).
-- Needs schema.sql and update-replies-page-and-emails.sql to have been run already.
-- Nothing here deletes or changes an existing reply.

-- 1. Stricter limits on what a guest can send. "NOT VALID" means the rules apply
--    to every NEW reply and never touch replies already saved.
do $$ begin
  alter table public.rsvps add constraint rsvps_party_max_6
    check (guest_count between 0 and 6) not valid;
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.rsvps add constraint rsvps_no_dietary
    check (dietary_requirements is null) not valid;          -- no longer asked on the form
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.rsvps add constraint rsvps_clean_text check (
    full_name !~ '[[:cntrl:]]'                                -- a name is one plain line
    and (message is null or message !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')
    and (time_zone is null or time_zone ~ '^[A-Za-z0-9_+/-]{1,64}$')
  ) not valid;
exception when duplicate_object then null; end $$;

-- 2. The public key may only add a reply. These helper functions were callable by
--    anyone (harmless, but nothing public needs them).
revoke execute on function public.rsvp_counts_as_attending(public.rsvps) from public, anon;
revoke execute on function public.is_rsvp_admin() from public, anon;
grant  execute on function public.is_rsvp_admin() to authenticated;

-- 3. Spam guard for the emails. Every reply is ALWAYS saved and shows on the
--    replies page. Only the email is skipped once more than 30 replies arrived in
--    the last hour, or 100 in the last day, so a script can't use up the daily
--    Gmail sending limit. Real guests never come close to that.
create index if not exists rsvps_created_at_idx on public.rsvps (created_at);

create or replace function public.rsvp_request_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.rsvps where created_at > now() - interval '1 hour') > 30
     or (select count(*) from public.rsvps where created_at > now() - interval '1 day') > 100 then
    return new;   -- saved, just not emailed
  end if;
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

-- 4. Only the latest reply counts. The replies page and the email match replies
--    by full name (ignoring capitals, spaces and punctuation); earlier ones are
--    kept, never deleted. "separate" = the couple said this reply is a different
--    person who shares the name, so it counts on its own. Guests can't set it.
alter table public.rsvps add column if not exists separate boolean not null default false;
grant update (separate) on public.rsvps to authenticated;

-- 5. The old totals view isn't used by the replies page (it counts everything there,
--    including the latest-reply rule), so remove it rather than leave wrong totals.
drop view if exists public.rsvp_summary;
