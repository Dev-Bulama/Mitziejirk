# Deploy on cPanel

Put it on a **staging subdomain first**. The live WordPress site stays untouched until the owner approves.

Not yet tried on a real cPanel account. The test suite was run on MySQL 8, which many cPanel hosts use.

## Before you start

- cPanel must have **Setup Node.js App** (from CloudLinux). If it does not, ask the host to turn it on.
- Node 20.9 or newer in its version list.
- A mailbox with SMTP details, and Stripe keys (test keys for staging).

## 1. Database

cPanel > MySQL Databases: create a database and a user, and add the user with **All Privileges**. Names get your account's prefix, like `acct_mitzies`.

## 2. Files

1. cPanel > Domains: create `staging.mitziesjerkkitchen.ca`.
2. Upload the project to a folder **outside** `public_html`, such as `/home/ACCT/mitzies`. Use Git Version Control, or a ZIP. Leave out `node_modules`, `.env`, `storage`, `screenshots` and `assets-source`.
3. Create `/home/ACCT/mitzies-uploads` for photos.

## 3. The app

cPanel > Setup Node.js App > Create application:

| Setting | Value |
|---|---|
| Node.js version | 22, or 20.9 and up |
| Application mode | Production |
| Application root | `mitzies` |
| Application URL | `staging.mitziesjerkkitchen.ca` |
| Application startup file | `app.js` |

Add the environment variables on the same page. They are the ones in [DEPLOY-HPANEL.md, step 3](DEPLOY-HPANEL.md#3-environment-variables), with:

- `UPLOAD_DIR` = `/home/ACCT/mitzies-uploads`
- `DB_HOST` = `127.0.0.1`. If that does not connect, use `localhost`

Do not set `PORT`. Save, then press **Run NPM Install**.

If the photo tool (`sharp`) will not install, the site still runs. New photos are then used at their original size, so ask for photos under 1 MB.

## 4. Tables, menu and first sign-in

At the top of the app's page, cPanel shows a command starting `source /home/ACCT/nodevenv/...`. Paste it into cPanel > Terminal. It opens the right Node version in the right folder. Then:

```bash
npm run setup
```

```bash
npm run admin -- "Mitzie" owner@example.com
```

If these say the database password is missing, copy `.env.example` to `.env` in the app folder, fill it in, run them again, then set the file so only you can read it:

```bash
chmod 600 .env
```

Press **Restart**.

## 5. Stripe webhook

Skip this if there is no Stripe account yet; see "No Stripe yet?" in [DEPLOY-HPANEL.md](DEPLOY-HPANEL.md#before-you-start). Otherwise, as in [DEPLOY-HPANEL.md, step 5](DEPLOY-HPANEL.md#5-stripe-webhook). If Stripe reports a 403 or 406, ask the host to exclude `/webhooks/stripe` from ModSecurity.

## 6. Scheduled jobs

cPanel > Cron Jobs:

| Minute / hour | Command |
|---|---|
| `*/5 * * * *` | `curl -fsS -H "x-cron-key: CRON_SECRET" https://staging.mitziesjerkkitchen.ca/cron/expire-holds >/dev/null` |
| `7 * * * *` | the same, with `/cron/reminders` |
| `12 * * * *` | the same, with `/cron/cook-sheet` |

## 7. SSL

cPanel > SSL/TLS Status > Run AutoSSL. Then cPanel > Domains > Force HTTPS Redirect.

## 8. Check, then go live

Use the checklist and the go-live steps in [DEPLOY-HPANEL.md](DEPLOY-HPANEL.md#8-check-staging). To switch the domain, back up WordPress, then create a second Node.js app on the main domain with the live variables and an empty database.

## Updating

1. Back up the database.
2. Upload the new files, or pull with Git.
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
