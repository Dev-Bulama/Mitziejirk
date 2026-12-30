# Deploy on cPanel

Put it on a **staging subdomain first**. The live WordPress site stays untouched until the owner approves.

Not yet tried on a real cPanel account. The steps were rehearsed from the ZIP on a test machine set up in a similar way. The test suite was run on MySQL 8, which many cPanel hosts use.

## Before you start

- cPanel must have **Setup Node.js App** (from CloudLinux). If it does not, ask the host to turn it on.
- Node 20.9 or newer in its version list.
- A mailbox with SMTP details, and Stripe keys (test keys for staging).

## 1. Database

cPanel > MySQL Databases: create a database and a user, and add the user with **All Privileges**. Names get your account's prefix, like `acct_mitzies`.

## 2. Files

1. cPanel > Domains: create `staging.mitziesjerkkitchen.ca`. Set its document root **outside** `public_html`, such as `staging.mitziesjerkkitchen.ca`. Inside `public_html`, WordPress's own rules can take over its pages.
2. File Manager: in your home folder (`/home/ACCT`), make two folders, `mitzies` and `mitzies-uploads`.
3. Upload `mitzies-site.zip` into `mitzies` and extract it there. `app.js` must sit directly inside `mitzies`. Then delete the ZIP.

`npm run package` makes the ZIP again, in `storage/`, from the last commit.

## 3. Settings file

1. File Manager > Settings > **Show Hidden Files**.
2. In `mitzies`, copy `.env.example` to `.env`, then edit `.env`:

| Name | Staging value |
|---|---|
| `SITE_URL` | `https://staging.mitziesjerkkitchen.ca` |
| `STAGING` | `1` |
| `DB_NAME` `DB_USER` `DB_PASSWORD` | from step 1, with the prefix. Put the password in single quotes |
| `DB_HOST` | leave `127.0.0.1`. If it does not connect, use `localhost` |
| `SESSION_SECRET` `CRON_SECRET` | two different long random strings, 40 letters and numbers or more |
| `UPLOAD_DIR` | `/home/ACCT/mitzies-uploads` |
| `UBER_CLIENT_ID` `UBER_CLIENT_SECRET` `UBER_CUSTOMER_ID` | Uber Direct dashboard. Leave empty to book couriers by hand |
| `SMTP_HOST` `SMTP_USER` `SMTP_PASSWORD` | cPanel > Email Accounts > Connect Devices |
| `STRIPE_...` | leave empty until there is a Stripe account |

3. Right-click `.env` > Change Permissions > `600`, so only you can read it.

Leave the other lines as they are.

## 4. The app, tables and first sign-in

cPanel > Setup Node.js App > Create application:

| Setting | Value |
|---|---|
| Node.js version | 22, or 20.9 and up |
| Application mode | Production |
| Application root | `mitzies` |
| Application URL | `staging.mitziesjerkkitchen.ca` |
| Application startup file | `app.js` |

Do not add variables here: `.env` has them, and a value typed here would win over it. Press Create, then **Run NPM Install**.

If the photo tool (`sharp`) will not install, the site still runs. New photos are then used at their original size, so ask for photos under 1 MB.

At the top of the page, cPanel shows a command starting `source /home/ACCT/nodevenv/...`. Paste it into cPanel > Terminal. Then run these, with the owner's real name and email:

```bash
npm run setup
```

```bash
npm run admin -- "Mitzie" owner@example.com
```

The second asks for a password of 12 characters or more. There is no default password. If there is no Terminal, ask the host to turn on Terminal or SSH.

Go back to the app's page and press **Restart**. Open `https://staging.mitziesjerkkitchen.ca/healthz`. It should say `ok`. Then sign in at `/admin` and save the e-Transfer email in Settings, or nobody can pay.

## 5. Stripe webhook

Skip this if there is no Stripe account yet; see "No Stripe yet?" in [DEPLOY-HPANEL.md](DEPLOY-HPANEL.md#before-you-start). Otherwise, as in [DEPLOY-HPANEL.md, step 5](DEPLOY-HPANEL.md#5-stripe-webhook). If Stripe reports a 403 or 406, ask the host to exclude `/webhooks/stripe` from ModSecurity.

## 6. Scheduled jobs

cPanel > Cron Jobs:

| Minute / hour | Command |
|---|---|
| `*/5 * * * *` | `curl -fsS -H "x-cron-key: CRON_SECRET" https://staging.mitziesjerkkitchen.ca/cron/expire-holds >/dev/null` |
| `7 * * * *` | the same, with `/cron/reminders` (also places weekly orders) |
| `12 * * * *` | the same, with `/cron/cook-sheet` |

## 7. SSL

cPanel > SSL/TLS Status > Run AutoSSL. Then cPanel > Domains > Force HTTPS Redirect.

## 8. Check, then go live

Use the checklist and the go-live steps in [DEPLOY-HPANEL.md](DEPLOY-HPANEL.md#8-check-staging). To switch the domain, back up WordPress, then create a second Node.js app on the main domain with the live variables and an empty database.

## Updating

1. Back up the database.
2. Upload the new ZIP and extract it over the old files. `.env` and the photos are not in the ZIP, so they stay.
3. Run NPM Install.
4. In Terminal, run `npm run setup`.
5. Press **Restart**.

## Backups and rolling back

- **Database:** cPanel > Backup Wizard, or a nightly cron job. `~/.my.cnf` holds the login, so no password shows in the job:

```bash
mysqldump --single-transaction acct_mitzies | gzip > ~/backups/mitzies-$(date +\%u).sql.gz
```

  This keeps seven days. Download one every week.
- **Photos:** `/home/ACCT/mitzies-uploads`.
- **Roll back:** put the previous files back, Run NPM Install, Restart. Migrations only add things, so older code keeps working.

Errors are in the log file named on the app's page.
