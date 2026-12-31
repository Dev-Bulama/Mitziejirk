# Deploy on cPanel

Put it on a **staging subdomain first**. The live WordPress site stays untouched until the owner approves.

Not yet tried on a real cPanel account. The steps were rehearsed from the ZIP on a test machine set up in a similar way. The test suite was run on MySQL 8, which many cPanel hosts use.

## Before you start

- cPanel must have **Setup Node.js App** (from CloudLinux). If it does not, ask the host to turn it on.
- Node 20.9 or newer in its version list.
- A mailbox (cPanel > Email Accounts) and its password. Stripe keys can come later.
- Terminal, in cPanel.

## 1. Address and SSL

1. cPanel > Domains: create `staging.mitziesjerkkitchen.ca`. Set its document root **outside** `public_html`, such as `staging.mitziesjerkkitchen.ca`. Inside `public_html`, WordPress's own rules can take over its pages.
2. If the domain's DNS is not run by this host, add an `A` record for `staging` there, with the same IP address as the main site.
3. cPanel > SSL/TLS Status > Run AutoSSL. Then Domains > Force HTTPS Redirect, for staging only.

## 2. Database

cPanel > MySQL Databases: create a **new** database and a user, and add the user with **All Privileges**. Never use the WordPress database. Names get your account's prefix, like `acct_mitzies`. Keep the password; step 5 asks for it.

## 3. Files

cPanel > Terminal. This makes a folder `mitzies` in your home folder, outside `public_html`:

```bash
git clone --depth 1 https://github.com/Dev-Bulama/Mitziejirk.git ~/mitzies
```

No Git on the host? Make the folder `mitzies` in File Manager and extract `mitzies-site.zip` into it, so `app.js` sits directly inside. The site then does not update by itself.

## 4. The app

cPanel > Setup Node.js App > Create application:

| Setting | Value |
|---|---|
| Node.js version | 22, or 20.9 and up |
| Application mode | Production |
| Application root | `mitzies` |
| Application URL | `staging.mitziesjerkkitchen.ca` |
| Application startup file | `app.js` |

Do not add variables here. The next step saves them in a file, and a value typed here would win over it. Press Create, then **Run NPM Install**.

If the photo tool (`sharp`) will not install, the site still runs. New photos are then used at their original size, so ask for photos under 1 MB.

## 5. Settings, tables and first sign-in

At the top of the app's page, cPanel shows a command starting `source /home/ACCT/nodevenv/...`. Paste it into cPanel > Terminal. Then run:

```bash
npm run begin
```

It asks for the web address, the database from step 2, the mailbox that sends emails, and the owner's email and new password. It checks the database and mailbox as you go. Passwords do not show as you type. If it stops, run it again.

Go back to the app's page and press **Restart**. `https://staging.mitziesjerkkitchen.ca/healthz` should say `ok`. Then sign in at `/admin` and save the e-Transfer email in Settings, or nobody can pay.

No Terminal? Ask the host to turn on Terminal or SSH. To change a setting later, edit `.env` in `mitzies` (File Manager > Settings > Show Hidden Files), then Restart. `.env.example` explains each line.

## 6. Scheduled jobs

`npm run begin` ends by printing the lines to add, each with its times: three jobs, and one that updates the site from GitHub. Add them in cPanel > Cron Jobs. They hold a private key, so do not share them. The hourly `reminders` job also places weekly orders.

## 7. Stripe webhook

Skip this if there is no Stripe account yet; see "No Stripe yet?" in [DEPLOY-HPANEL.md](DEPLOY-HPANEL.md#before-you-start). Otherwise, as in [DEPLOY-HPANEL.md, step 5](DEPLOY-HPANEL.md#5-stripe-webhook). If Stripe reports a 403 or 406, ask the host to exclude `/webhooks/stripe` from ModSecurity.

## 8. Check, then go live

Use the checklist and the go-live steps in [DEPLOY-HPANEL.md](DEPLOY-HPANEL.md#8-check-staging). From a computer with the code, `npm run check -- https://staging.mitziesjerkkitchen.ca` places a made-up order in a real browser and cancels it. To switch the domain, back up WordPress, then create a second Node.js app on the main domain with the live variables and an empty database.

## Updating

With the update job from step 6, the host looks at GitHub every 5 minutes. When there is a new version it installs it, updates the database and restarts. If the new version does not start, it puts the last one back.

| I want to | In Terminal, after the `source` command |
|---|---|
| Update now | `npm run deploy` |
| Install again, even with nothing new | `npm run deploy -- --force` |
| See what happened | `tail -50 storage/deploy.log` |
| Stop updating by itself | Delete that line in Cron Jobs |

It follows the branch that was cloned. Do not edit code on the host, because the next update replaces it. `.env` and photos are never touched. **Use this on staging.** On the live site, back up the database and update by hand.

From a ZIP: back up the database, extract the new ZIP over the old files, Run NPM Install, run `npm run setup`, then Restart.

## Backups and rolling back

- **Database:** cPanel > Backup Wizard, or a nightly cron job. `~/.my.cnf` holds the login, so no password shows in the job:

```bash
mysqldump --single-transaction acct_mitzies | gzip > ~/backups/mitzies-$(date +\%u).sql.gz
```

  This keeps seven days. Download one every week.
- **Photos:** `/home/ACCT/mitzies-uploads`.
- **Roll back:** put the previous files back, Run NPM Install, Restart. Migrations only add things, so older code keeps working.

Errors are in the log file named on the app's page.
