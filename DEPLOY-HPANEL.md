# Deploy on Hostinger (hPanel)

Put it on a **staging subdomain first**. The live WordPress site stays untouched until the last section, and that section needs the owner's go-ahead.

Not yet tried on a real Hostinger account. Menu names may differ a little from what you see.

## Before you start

- **A plan that runs Node.js apps.** Hostinger's own pages disagree on which plans do. Check: hPanel > Websites > Add website should offer **Node.js Web App**.
- **Node 20.9 or newer.** 22 is fine.
- **A mailbox** such as `info@mitziesjerkkitchen.ca`, with its SMTP details (hPanel > Emails).
- **Stripe keys.** Test keys for staging, live keys for the real site.

**No Stripe yet?** The site can open without it. Leave the three `STRIPE_` values empty and skip step 5: the card choice is then hidden. In Settings, save the e-Transfer email, and turn on Pay at pickup if you want it. Until one of these is set, checkout asks people to call. You can add Stripe later without changing the site's code, but do the card checks in step 8 with test keys first.

## 1. Database

1. hPanel > Databases > create a MySQL database. Note its name, user and password.
2. The app and database are on the same server, so `DB_HOST` is `127.0.0.1`. If that does not connect, use `localhost`.

## 2. Staging app

1. Websites > Add website > Node.js Web App, on `staging.mitziesjerkkitchen.ca`.
2. Connect the GitHub repository, or upload a ZIP without `node_modules`, `.env`, `storage`, `screenshots` and `assets-source`.
3. Settings:

| Setting | Value |
|---|---|
| Framework | Express |
| Node version | 22 (or 20.9 and up) |
| Install command | `npm install --omit=dev` |
| Build command | leave empty: the CSS is already built |
| Entry file | `app.js` |
| Start command, if asked | `npm start` |

Do not set `PORT`. Hostinger gives it to the app.

## 3. Environment variables

Add these in the app's Environment variables, then redeploy. The full list is in `.env.example`.

| Name | Staging value |
|---|---|
| `NODE_ENV` | `production` |
| `SITE_URL` | `https://staging.mitziesjerkkitchen.ca` |
| `STAGING` | `1` |
| `DB_HOST` `DB_NAME` `DB_USER` `DB_PASSWORD` | from step 1 |
| `SESSION_SECRET` `CRON_SECRET` | two different long random strings |
| `UPLOAD_DIR` | a folder **outside** the app, such as `/home/USER/mitzies-uploads` |
| `STRIPE_SECRET_KEY` `STRIPE_PUBLISHABLE_KEY` | Stripe **test** keys |
| `STRIPE_WEBHOOK_SECRET` | from step 5 |
| `UBER_CLIENT_ID` `UBER_CLIENT_SECRET` `UBER_CUSTOMER_ID` | Uber Direct dashboard. Leave empty to book couriers by hand |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASSWORD` `MAIL_FROM` | from the mailbox |

Make a random string on your computer:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`UPLOAD_DIR` matters: if it is inside the app, a redeploy can delete Mitzie's photos.

## 4. Tables, menu and first sign-in

**With SSH** (hPanel > Advanced > SSH Access), from the app's folder. These commands read the same names from a `.env` file, so make one there first if the variables are not set in SSH.

```bash
npm run setup
```

```bash
npm run admin -- "Mitzie" owner@example.com
```

The second asks for a password of 12 characters or more. There is no default password.

**Without SSH:** hPanel > Databases > Remote MySQL, allow your own IP address. On your computer, put the database details in `.env` with the remote host name, run the same two commands, then **remove your IP address again**.

`npm run setup` is safe to repeat. It never overwrites the owner's changes.

## 5. Stripe webhook

1. Stripe > Developers > Webhooks > Add endpoint: `https://staging.mitziesjerkkitchen.ca/webhooks/stripe`
2. Events: `payment_intent.succeeded` and `checkout.session.completed`.
3. Copy the signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`. Redeploy.
4. For Apple Pay, add the domain in Stripe > Settings > Payment method domains.

## 6. Scheduled jobs

hPanel > Advanced > Cron Jobs. Every job is safe to run late or twice.

| When | Command |
|---|---|
| Every 5 minutes | `curl -fsS -H "x-cron-key: CRON_SECRET" https://staging.mitziesjerkkitchen.ca/cron/expire-holds` |
| Every hour | the same, ending `/cron/reminders` (also places weekly orders) |
| Every hour | the same, ending `/cron/cook-sheet` |

Replace `CRON_SECRET` with your value. The app works out Toronto time itself, so the server's time zone does not matter.

## 7. SSL

hPanel > Security > SSL: install the free certificate and force HTTPS. Sign-in and carts need HTTPS.

## 8. Check staging

- [ ] `/healthz` says `ok`
- [ ] With Stripe only: place a card order with Stripe's test card `4242 4242 4242 4242`. The page says confirmed, both emails arrive, and it shows in `/admin`
- [ ] With Stripe only: cancel it. Stripe shows the refund
- [ ] Place an e-Transfer order, then press **Money arrived**
- [ ] Upload a dish photo, redeploy, and check that it is still there
- [ ] `/food/oxtail/` goes to `/menu/oxtail`
- [ ] Mitzie has checked everything marked "Please check" in Settings and Delivery

## 9. Going live (only with the owner's approval)

1. Back up WordPress: files and database. Keep the copy for at least a month.
2. Make a **new, empty** database for the live site, so test orders stay behind. Repeat step 4 on it.
3. Point the domain at the Node.js app, with these changes: `SITE_URL=https://mitziesjerkkitchen.ca`, no `STAGING`, live Stripe keys, a new live webhook, and new secrets.
4. Move the cron jobs to the live address.
5. Repeat step 8 with one small real order, then refund it.
6. Google Search Console: submit `https://mitziesjerkkitchen.ca/sitemap.xml`.

## Backups

- **Daily:** the database. Use Hostinger's backups, or phpMyAdmin > Export.
- **Weekly:** the `UPLOAD_DIR` folder.
- Once, try restoring a copy into a spare database. A backup nobody has restored is only a hope.

## Rolling back

- **A bad update:** redeploy the previous commit. Migrations only add things, so older code keeps working.
- **Bad data:** Settings > Stop taking new orders, restore the database, then turn orders on again. Compare with Stripe for orders paid since that backup.
- **On launch day:** point the domain back to WordPress.

## If something is wrong

| What you see | Look at |
|---|---|
| App will not start | Deployment logs. A missing variable is named there |
| Sign-in or cart forgets you | HTTPS is off, or `TRUST_PROXY` is not `1` |
| Orders stay "Awaiting payment" | Stripe > Webhooks > recent deliveries, then the signing secret |
| No emails | SMTP details, then the `notifications_log` table |
| "Something broke on our side" | App logs, then `/healthz` for the database |
