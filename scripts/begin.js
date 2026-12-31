'use strict';
// npm run begin   First set-up on a host: asks a few questions, writes .env, makes the tables, menu and owner sign-in.
// Safe to run again. It keeps an .env that is already there.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawnSync } = require('child_process');
const { Writable } = require('stream');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, '.env');
let hidden = false;
const out = new Writable({ write(chunk, _enc, done) { if (!hidden) process.stdout.write(chunk); done(); } });
const rl = readline.createInterface({ input: process.stdin, output: out, terminal: process.stdin.isTTY });
const lines = []; const waiting = []; // keeps pasted lines until they are asked for
rl.on('line', (l) => { if (waiting.length) waiting.shift()(l); else lines.push(l); });
rl.on('close', () => { while (waiting.length) waiting.shift()(null); });
async function ask(label, { fallback = '', secret = false, ok = () => '' } = {}) {
  for (;;) {
    process.stdout.write(`${label}${fallback ? ` [${fallback}]` : ''}: `);
    hidden = secret;
    const raw = lines.length ? lines.shift() : await new Promise((r) => { if (rl.closed) r(null); else waiting.push(r); });
    hidden = false; if (secret) process.stdout.write('\n');
    if (raw === null) throw new Error('Stopped before the end. Run it again.');
    const v = (secret ? raw : raw.trim()) || fallback; const wrong = ok(v);
    if (!wrong) return v;
    console.log(`  ${wrong}`);
  }
}
const isEmail = (v) => (/^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/.test(v) ? '' : 'Enter an email address.');
const need = (v) => (v ? '' : 'This cannot be empty.');
/** Quote a value so passwords with # or spaces survive. */
function quote(v) { const q = ["'", '`', '"'].find((c) => !v.includes(c)); if (!q || (q === '"' && v.includes('\\'))) throw new Error('That password uses an unusual mix of quotes. Please change it in cPanel to letters, numbers and - or _.'); return q + v + q; }
const secret = () => crypto.randomBytes(32).toString('hex');

async function database() {
  const mysql = require('mysql2/promise');
  for (;;) {
    const name = await ask('Database name, with its prefix, like acct_mitzies', { ok: need });
    const user = await ask('Database user, with its prefix', { fallback: name });
    const password = await ask('Database password (it does not show as you type)', { secret: true, ok: need });
    let last;
    for (const host of ['127.0.0.1', 'localhost']) {
      try { const c = await mysql.createConnection({ host, user, password, database: name }); await c.end(); console.log('  Connected to the database.'); return { host, name, user, password }; } catch (e) { last = e; }
    }
    console.log(`  Could not connect: ${last.message}\n  Check the three values, and that the user was added to the database with All Privileges.`);
  }
}
async function mailbox() {
  const nodemailer = require('nodemailer');
  for (;;) {
    const user = await ask('Mailbox that sends the emails, like info@mitziesjerkkitchen.ca (press Enter to skip for now)', { ok: (v) => (v ? isEmail(v) : '') });
    if (!user) return null;
    const host = await ask('Outgoing mail server', { fallback: `mail.${user.split('@')[1]}` });
    const port = Number(await ask('Port', { fallback: '465', ok: (v) => (/^\d+$/.test(v) ? '' : 'Enter a number.') }));
    const password = await ask('Mailbox password (it does not show as you type)', { secret: true, ok: need });
    try { await nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass: password }, connectionTimeout: 15000, greetingTimeout: 15000 }).verify(); console.log('  The mail server accepted it.'); return { host, port, user, password }; } catch (e) { console.log(`  The mail server said no: ${e.message}`); }
  }
}

(async () => {
  if (fs.existsSync(FILE)) console.log('Keeping the .env that is already here.\n');
  else {
    const site = await ask('Web address of this site', { fallback: 'https://staging.mitziesjerkkitchen.ca', ok: (v) => (/^https:\/\/[a-z0-9.:-]+$/i.test(v) ? '' : 'It must start with https:// and have nothing after the name.') });
    const staging = /^https:\/\/staging\./i.test(site);
    const db = await database(); const mail = await mailbox();
    const uploads = path.join(path.dirname(fs.realpathSync(ROOT)), 'mitzies-uploads'); fs.mkdirSync(uploads, { recursive: true });
    const set = {
      NODE_ENV: 'production', SITE_URL: site, STAGING: staging ? '1' : '', DB_HOST: db.host, DB_NAME: db.name, DB_USER: db.user, DB_PASSWORD: quote(db.password), SESSION_SECRET: secret(), CRON_SECRET: secret(), UPLOAD_DIR: quote(uploads),
      ...(mail ? { SMTP_HOST: mail.host, SMTP_PORT: mail.port, SMTP_USER: mail.user, SMTP_PASSWORD: quote(mail.password), MAIL_FROM: `"Mitzie's Jerk Kitchen <${mail.user}>"` } : {})
    };
    const text = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8').split('\n').map((l) => { const k = l.split('=')[0]; return k in set ? `${k}=${set[k]}` : l; }).join('\n');
    fs.writeFileSync(FILE, text, { mode: 0o600, flag: 'wx' });
    console.log(`\nSettings saved. Photos will be kept in ${uploads}\n`);
  }
  const step = (file, args = [], opts = {}) => { if (spawnSync(process.execPath, [path.join(__dirname, file), ...args], { stdio: 'inherit', ...opts }).status !== 0) throw new Error('That step failed. Fix the message above, then run this again.'); };
  step('migrate.js'); step('seed.js');
  console.log('');
  const name = await ask("Owner's first name", { fallback: 'Mitzie' });
  const email = await ask("Owner's email, for signing in", { ok: isEmail });
  const password = await ask('Choose a sign-in password, 12 characters or more (it does not show)', { secret: true, ok: (v) => (v.length >= 12 ? '' : 'Please use 12 characters or more.') });
  if (await ask('Type it once more', { secret: true }) !== password) throw new Error('The two passwords are different. Run this again.');
  step('create-admin.js', [name, email], { stdio: ['pipe', 'ignore', 'inherit'], input: `${password}\n` });
  rl.close();

  const config = require('../config'); const curl = (job) => `curl -fsS -H "x-cron-key: ${config.cronSecret}" ${config.siteUrl}/cron/${job} >/dev/null`;
  console.log(`\nDone. ${email} can sign in at ${config.siteUrl}/admin\n\nNow press Restart on the Node.js app page. Then add these in cPanel > Cron Jobs.\nThey hold a private key, so do not share them.\n
Every 5 minutes  (*/5 * * * *)\n${curl('expire-holds')}\n
Every hour  (7 * * * *)\n${curl('reminders')}\n
Every hour  (12 * * * *)\n${curl('cook-sheet')}\n${fs.existsSync(path.join(ROOT, '.git')) ? `\nEvery 5 minutes  (*/5 * * * *), to update this site by itself from GitHub\n/bin/bash ${ROOT}/scripts/deploy.sh >> ${ROOT}/storage/deploy.log 2>&1\n` : ''}${os.EOL}`);
  process.exit(0);
})().catch((e) => { console.error(`\n${e.message}`); process.exit(1); });
