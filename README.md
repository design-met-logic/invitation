# Samuvel & Priyanka: wedding website

A one-page site: tap to open, the invitation film plays (opening, family,
celebration, dress code), then it dissolves into the RSVP page, written
directly on the watercolor paper, while the wedding music carries on.

| File | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The invitation and RSVP page |
| `config.js` | The only file to edit: Supabase URL + anon key, max party size |
| `supabase/schema.sql` | Database table + access rules, run once (replies are counted by India / USA / Other from the guest's device time zone) |
| `supabase/update-replies-page-and-emails.sql`, `supabase/update-security-and-latest-reply.sql` | Later updates, run in that order after schema.sql |
| `assets/` | Film, music, paper, fonts (self-hosted), Supabase browser library |

Direct link to the RSVP page (skips the film): `…/#rsvp`.
Preview without saving anything: `…/?demo#rsvp`.

## Set up Supabase (about 5 minutes)

1. Create a free project at supabase.com.
2. SQL Editor → New query → paste `supabase/schema.sql`. On the last lines,
   replace `CHANGE-ME@example.com` with the email(s) that should see replies.
   Run it.
3. Authentication → Users → Add user → same email + a password
   (tick "Auto confirm"). Optionally turn off "Allow new users to sign up"
   under Authentication → Sign In / Providers.
4. Project Settings → API: copy the Project URL and the `anon` `public` key
   into `config.js`.

## How replies are protected

- Guests can only **add** a reply (insert-only, no read-back).
- Only signed-in emails listed in `rsvp_admins` can read or remove replies.
- `guest_count` is the whole party **including** the person replying;
  declines are stored as 0, so "Guests attending" is a plain sum.
- The database itself rejects an acceptance with no guest count and a decline
  with guests or dietary notes.

## Hosting

Any static host works (GitHub Pages, Netlify, Cloudflare Pages, Vercel).
Upload the whole folder as-is; there is no build step.

Live site: https://design-met-logic.github.io/invitation/ (GitHub Pages, deployed
from this repository's default branch, / root).
