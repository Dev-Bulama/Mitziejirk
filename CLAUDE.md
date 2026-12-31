# Mitzie's Jerk Kitchen: pre-order website

Pre-order food site for a Jamaican kitchen in Etobicoke, Toronto. Replaces the WordPress site at mitziesjerkkitchen.ca.
The full brief is `docs/BRIEF.md`. It is the source of truth; read it before working.

## Current phase

All phases are built. **Not deployed.** Never replace the live site without separate approval.
Not yet tested: real Stripe (the user has no test keys for now; `tests/stripe.test.js` uses a stand-in library), real SMTP, a real Hostinger or cPanel account, screen readers, real Uber Direct (`tests/extras.test.js` uses a stand-in).
Hosting: the user chose cPanel. Staging is not set up yet; it waits for the user's steps in cPanel.
Findings, sitemap and conflicts: `docs/PHASE-0.md`. Open business facts: `OWNER-QUESTIONS.md`.

## How to work

- Phases run in order (brief, section 11). STOP at each gate and wait for `APPROVED` or changes.
- Commit after each approved phase. Never commit `.env`.
- Screenshot each page at 390, 768 and 1440px, full page, to `screenshots/{phase}/{page}-{width}.png`. Open and check them before showing. Update `screenshots/index.html`.
- Never invent a business fact, price, allergen, review or photo. Use a marked setting and add it to `OWNER-QUESTIONS.md`.
- Old site: fetch one URL at a time, 10 seconds apart, saving locally. If refused, stop and ask the user for the uploads folder.
- callchefathome.com is a quality bar only. Copy nothing from it.

## Architecture

Node 20.9+, Express 4, EJS, compiled Tailwind 3, vanilla JS, CommonJS, MySQL 8 / MariaDB 10.6+. Tests pass on MySQL 8.0 and MariaDB 10.11.

`routes -> controllers -> services -> repositories`. SQL lives in `repositories/` (plus a few single statements in services). Because all phases were approved in one run, there was no JSON phase: repositories went straight to MySQL.

- `app.js`: startup file, listens on `process.env.PORT`.
- `services/scheduling.js`: pure date, window and lead-time rules. `now` is passed in.
- `services/availability.js`: joins those rules to live stock.
- `services/orders.js`: the only place that decides stock. It locks the window, then each dish by id, in one transaction.
- Stock is never a counter. Portions left = limit - committed orders - holds that have not expired.
- `config/defaults.js`: every owner setting. Add one there and it appears in admin Settings.
- `services/notify.js`: each message has a dedupe key, so jobs and webhooks can repeat safely.
- `public/js/site.js`: every form is a normal POST. The script swaps elements marked `data-live` instead of reloading.
- `views/admin`, `middleware/admin.js`: roles are owner, kitchen, driver. Routes set access in `routes/admin.js`.
- `config/couriers.js`: delivery partners, booked by hand. An order has a driver or a courier, never both. `services/couriers.js` books Uber Direct itself when `UBER_*` keys exist; the 5-minute job follows it. DoorDash is by hand.
- `services/stock.js`: what a set of lines uses. A pack (`pack_items`) takes its own portions and those of each dish inside, copied to `order_item_parts`.
- `services/weekly.js`: the hourly `reminders` job turns weekly orders into normal ones. No automatic card charge.
- Mix-Up Box counts its own portions. It does not reduce the meats inside it.

## Rules

- Money is integer cents. Times are stored in UTC; rules run in America/Toronto.
- The server recalculates price, stock, window and lead time at checkout.
- No Docker, Redis, workers, WebSockets, or packages that compile on install. Playwright is a dev dependency only.
- Compiled CSS is committed. Uploads live outside the deployed code.

## Colour contrast (calculated, WCAG AA needs 4.5 for small text)

| Token | On white | On ash | On char |
|---|---|---|---|
| jerk-red #ED1A23 | 4.40 | 4.00 | 3.75 |
| jerk-red-deep #CF111A | 5.60 | 5.09 | 2.94 |
| flag-green #00A34D | 3.31 | 3.00 | 4.98 |
| flag-green-deep #007A3A | 5.46 | 4.96 | 3.02 |
| flag-gold #E6E51A | 1.35 | 1.22 | 12.23 |
| smoke #5C5C5C | 6.69 | 6.07 | 2.46 |

On char, use white or gold for small text; neither red nor smoke passes there.

## Commands

| Command | What it does |
|---|---|
| `npm run setup` | Create tables, add the starting menu. Safe to repeat |
| `npm run admin -- "Name" email` | Create an owner, or reset their password |
| `npm run dev` | Start on port 3000 |
| `npm run css` | Rebuild CSS after changing views. Commit the result |
| `npm test` | All tests. Each file makes its own `mitzies_test_*` database |
| `npm run begin` | First set-up on a host: writes `.env`, tables, menu, owner sign-in |
| `npm run check -- URL` | Orders on a running **test** site in a browser. Refuses a site Google may list |
| `npm run deploy` | On the host: pull from GitHub, install, migrate, restart, undo if broken. Staging's cron runs it, so **every push to the cloned branch goes to staging** |
| `npm run package` | Make the cPanel upload ZIP in `storage/` from the last commit |
| `npm run demo` | **Deletes all orders** and adds made-up ones. Refuses in production |
| `npm run screenshots` | Needs demo data, a running app and Playwright |

Local `.env`: `DB_PASSWORD`, and `FAKE_PAYMENTS=1` for card payments without Stripe, `FAKE_COURIER=1` for Uber Direct without an account. Without SMTP, emails are saved to `storage/outbox`.
