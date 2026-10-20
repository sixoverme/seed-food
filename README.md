# Seed Theater app

Seed Theater's food app: intake, store, boxes, drop-offs. Built by Daniel as a donation to Seed. Open source.
It is Seed's app, separate from the fridge map. It reads and posts to the map only through the map's public API.

## Stack

- `public/` static site (vanilla HTML/JS), installable on a phone home screen
- Supabase: Postgres + Auth + one Edge Function (`claim`)
- Netlify hosts `public/`
- `vendor/supabase-2.117.2.js` is supabase-js (MIT), kept local so the app opens with no signal

## Sign-in

| Step | What happens |
|---|---|
| Invite | An admin taps Invite someone, picks Volunteer or Admin, texts the link |
| Join | The link (`/?join=<code>`) asks for name, email, password; works once; runs out in 14 days |
| Stay in | The session lives in the phone's storage and refreshes itself |
| Locked out | An admin opens the person and taps New sign-in link; it sets a new password and signs out old devices |
| Turn off | An admin turns off access; that person reads nothing from then on |

- No public signup and no email is ever sent.
- Seed always keeps one active admin. The database refuses the change that would leave none.
- iPhone home-screen apps keep separate storage from Safari, so iPhone users sign in once more after adding it.

## Setup

1. Check the Supabase free plan limit (2 active projects) before creating `seed-theater`.
2. Run `supabase/migrations/*.sql` in order (SQL editor, or `supabase db push`).
3. Auth settings: turn OFF "Allow new users to sign up".
4. Deploy the function: `supabase functions deploy claim --no-verify-jwt --use-api`.
5. Put the project URL and anon key in `public/config.js`.
6. Deploy `public/` to Netlify. Each deploy spends credits, so batch them.
7. Get the first admin link and open it:
   `select code from invites where label = 'first admin' and claimed_at is null;`
   then `https://<site>/?join=<code>`. Invite Elizabeth as an admin from People.

A free Supabase project pauses after a week with no use. Daily use keeps it awake.

## Tests

`tests/run.sh` runs everything locally and never reaches a real project.

- `tests/sql` runs the migrations in PGlite and checks the row rules and claim steps
- `tests/functions.mjs` runs the claim function in Deno against a fake API
- `tests/app` drives the real `app.js` in headless Chrome against a fake Supabase
- `tests/app/shot.js` + `preview.html` render each screen at phone width for a look
