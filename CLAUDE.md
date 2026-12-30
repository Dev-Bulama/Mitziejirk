# Mitzie's Jerk Kitchen: pre-order website

Pre-order food site for a Jamaican kitchen in Etobicoke, Toronto. Replaces the WordPress site at mitziesjerkkitchen.ca.
The full brief is `docs/BRIEF.md`. It is the source of truth; read it before working.

## Current phase

**Phase 0 approved.** The user then approved running all remaining phases without stopping at each gate. Never replace the live site without separate approval.
Findings, sitemap and conflicts: `docs/PHASE-0.md`. Open business facts: `OWNER-QUESTIONS.md`.

## How to work

- Phases run in order (brief, section 11). STOP at each gate and wait for `APPROVED` or changes.
- Commit after each approved phase. Never commit `.env`.
- Screenshot each page at 390, 768 and 1440px, full page, to `screenshots/{phase}/{page}-{width}.png`. Open and check them before showing. Update `screenshots/index.html`.
- Never invent a business fact, price, allergen, review or photo. Use a marked setting and add it to `OWNER-QUESTIONS.md`.
- Old site: fetch one URL at a time, 10 seconds apart, saving locally. If refused, stop and ask the user for the uploads folder.
- callchefathome.com is a quality bar only. Copy nothing from it.

## Architecture (planned)

Node 20+, Express, EJS, compiled Tailwind, vanilla JS, CommonJS. MySQL 8 / MariaDB 10.6+ from phase 4.

`routes -> controllers -> services -> repositories`. Repositories read JSON in phases 1-3 and MySQL from phase 4, with the same async interface, so views and routes do not change.

- `app.js`: startup file at the root, listens on `process.env.PORT`.
- `services/scheduling.js`: pure date, window and lead-time rules. No I/O; `now` is passed in, so it can be tested.
- Stock holds and row locks sit in the repository layer (phase 4).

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

None yet. Added in phase 1.
