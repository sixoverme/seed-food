# Seed Theater app

Seed Theater's food app: intake, store, boxes, drop-offs. Built by Daniel as a donation to Seed. Open source.
It is Seed's app, separate from the fridge map. It reads and posts to the map only through the map's public API.

## Stack

- `public/` static site (vanilla HTML/JS), installable on a phone home screen
- Supabase: Postgres + Auth + one Edge Function (`claim`)
- Netlify hosts `public/`
- `vendor/supabase-2.117.2.js` is supabase-js (MIT), kept local so the app opens with no signal
- Sort, Fridges and Drop-off read the fridge map's public fridge list with the map's own public key (in `config.js`). Nothing writes to the map.
- Drop photos go to Seed's private `drops` storage bucket, shrunk to about 1600px first.
- Reports read two views in `003_reports.sql`, `food_in` and `ledger`, in pages of 1000 rows. The Excel file is built in the browser with no library.
- `scan.js` reads barcodes with the phone's own reader, or with `vendor/barcode-detector` (MIT) and its zxing WebAssembly file where there isn't one. Pictures never leave the phone.
- A barcode Seed hasn't logged is looked up on Open Food Facts. Only the barcode is sent.

## Screens built

| Screen | What it does |
|---|---|
| Sign in, join, People | Invite links, passwords, turning access on and off |
| Intake | Pick the donor and date, then log what came in: tap a pill for anything logged before and type how many, scan a barcode with the camera, or count or weigh something new. Weights take lb, oz, lb + oz, g, or kg, and are optional on counted food. The intake in progress stays on the phone until it's saved. |
| Donors | Everyone who gives food, with their details and drop-offs. Edit, archive, or combine two names for one donor. |
| Sort | Each new line splits into parts: a store spot, a fridge box, or compost. Undo per part. |
| Fridges | Each fridge's box: fix amounts, move food out, add from the store, mark ready. Close out the compost bin. |
| Drop-off | Take ready boxes, put back one taken by mistake (drivers only their own, the crew any), pick the stop, uncheck what didn't go in, run the maintenance checks, photo, how full, close. Drivers see only this. |
| Store | Seed's shelves, fridges, and bins. Recount a spot (a lower count means clients took it), move food, add or remove spots, scan out a client pickup. |
| Reports | Totals and charts for a date range, in pounds, packages, and pieces. Add weights fills in food nobody had weighed. Six grant spreadsheets as CSV, or all of them as tabs in one Excel file. |

Today is still in `mockups/index.html`.

The app never writes to the fridge map. A closed drop is saved in Seed's database with `map_posted_at` empty.

## Demo

https://sixoverme.github.io/seed-food/ runs the app against a fake Supabase with made-up data. What gets added stays in that browser, and Start over clears it. The sign-in screen offers three demo accounts: an admin, a volunteer, and a partner-org driver. Sort and Drop-off read the real fridge map's public list and never write to it.

- `./demo.sh` serves the same demo on http://localhost:8780
- `./demo.sh --build DIR` writes it as a static site
- `.github/workflows/pages.yml` builds and publishes it on every push to `master`
- `demo/demo.js` adds the demo strip and account buttons. It's never part of the real app.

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
5. Put the project URL and anon key in `public/config.js`. The `map` block is already filled in.
6. Deploy `public/` to Netlify. Each deploy spends credits, so batch them.
7. Get the first admin link and open it:
   `select code from invites where label = 'first admin' and claimed_at is null;`
   then `https://<site>/?join=<code>`. Invite Elizabeth as an admin from People.

A free Supabase project pauses after a week with no use. Daily use keeps it awake.

## Tests

`tests/run.sh` runs everything locally, all parts at once, and never reaches a real project.

- `tests/sql` runs the migrations in PGlite and checks the row rules and claim steps
- `tests/functions.mjs` runs the claim function in Deno against a fake API
- `tests/app` drives the real app in headless Chrome against a fake Supabase, fake fridge map, and fake Open Food Facts
- `tests/app/camera.py` plays a drawn barcode as Chrome's camera and scans it with the real reader (needs ffmpeg)
- `tests/app/fit.js` opens every screen at phone, tablet, and laptop widths and fails if anything is cut off
- `tests/app/shot.js` + `preview.html` render each screen at phone width, and intake at laptop width, for a look
- `./demo.sh` serves the demo locally (see Demo above)
