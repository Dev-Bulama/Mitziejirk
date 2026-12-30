'use strict';
// DEVELOPMENT ONLY. Run scripts/demo-data.js and start the app first. Needs Playwright (npm i -D playwright, or a global install).
// Use: node scripts/screenshots.js [customer|states|admin|emails]
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { chromium } = require('playwright');

const base = process.env.BASE_URL || 'http://localhost:3000';
const root = path.join(__dirname, '..', 'screenshots');
const WIDTHS = [390, 768, 1440];
const only = process.argv[2];
const problems = [];

async function shoot(page, phase, name, width, full = true) {
  await page.evaluate(() => document.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; }));
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 5000 }).catch(() => problems.push(`${name}: a picture did not load`));
  await page.waitForTimeout(250);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  if (wide > width) problems.push(`${name} at ${width}: page is ${wide} wide`);
  fs.mkdirSync(path.join(root, phase), { recursive: true });
  await sharp(await page.screenshot({ fullPage: full })).png({ palette: true, colours: 128, effort: 4 }).toFile(path.join(root, phase, `${name}-${width}.png`));
}
const pool = async (jobs, n = 4) => { const q = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const j = q.shift(); try { await j(); } catch (e) { problems.push(e.message.split('\n')[0]); } } })); };

(async () => {
  const browser = await chromium.launch();
  const context = async (w, extra) => { const c = await browser.newContext({ viewport: { width: w, height: w < 500 ? 844 : 1000 }, ...extra }); c.setDefaultTimeout(8000); c.on('page', (p) => p.on('pageerror', (e) => problems.push(`script error: ${e.message}`))); return c; };
  const pages = async (phase, list, w, c) => pool(Object.entries(list).map(([name, url]) => async () => { const p = await c.newPage(); await p.goto(base + url); await shoot(p, phase, name, w); await p.close(); }));

  const customer = { home: '/', menu: '/menu', dish: '/menu/jerk-chicken', 'dish-pack': '/menu/demo-family-pack', cart: '/cart', delivery: '/delivery', catering: '/catering', 'our-story': '/our-story', gallery: '/gallery', faq: '/faq', contact: '/contact', track: '/track', account: '/account', privacy: '/privacy', terms: '/terms', refunds: '/refunds', allergens: '/allergens', accessibility: '/accessibility', cookies: '/cookies', 'not-found': '/nothing-here' };
  const admin = { today: '/admin', 'cook-sheet': '/admin/cook-sheet', orders: '/admin/orders', 'phone-order': '/admin/orders/new', calendar: '/admin/calendar', portions: '/admin/stock', menu: '/admin/menu', dish: '/admin/menu/3', shopping: '/admin/shopping', weekly: '/admin/weekly', 'dish-pack': '/admin/menu/PACK', catering: '/admin/catering', delivery: '/admin/delivery', customers: '/admin/customers', discounts: '/admin/discounts', reports: '/admin/reports', settings: '/admin/settings' };

  const pickTime = async (p) => p.selectOption('#start-c', await p.$eval('#start-c', (el) => [...el.options].find((o) => o.value && !o.disabled).value));
  async function states(w) {
    const c = await context(w); const p = await c.newPage(); const s = (n, f) => shoot(p, 'phase-2-states', n, w, f);
    await p.goto(`${base}/cart`); await s('cart-empty');
    await p.goto(`${base}/menu`); await p.click('a[href="/menu/jerk-chicken"]'); await p.waitForSelector('#dish-sheet[open]'); await p.waitForTimeout(300); await s('dish-sheet-open', false);
    await p.click('#dish-sheet .dish-buy .btn-red'); await p.waitForTimeout(500); await s('dish-choose-spice', false);
    await p.click('#dish-sheet label:has-text("Spicy")'); await p.click('#dish-sheet .dish-buy .btn-red'); await p.waitForTimeout(600);
    await p.click('header [data-open=cart-drawer]'); await p.waitForTimeout(400); await s('cart-drawer', false);
    await p.goto(`${base}/menu/chicken-soup`); await s('dish-sold-out');
    await p.goto(`${base}/checkout`); await s('checkout');
    await p.click('#pay-button'); await p.waitForSelector('[data-error-summary]'); await s('checkout-errors');
    await pickTime(p); await p.waitForTimeout(500);
    await p.fill('#name', 'Test Person'); await p.fill('#phone', '416 555 0100'); await p.fill('#email', 'test@example.com');
    await p.check('input[name=payment][value=etransfer]'); await p.click('#pay-button'); await p.waitForURL('**/order/*'); await s('order-waiting-etransfer');
    await p.goto(`${base}/menu/jerk-chicken`); await p.check('main input[value=mild]'); await p.click('main .dish-buy .btn-red'); await p.waitForURL('**/cart'); await s('cart');
    await p.goto(`${base}/checkout`); await pickTime(p); await p.waitForTimeout(500);
    await p.fill('#name', 'Test Person'); await p.fill('#phone', '416 555 0100'); await p.fill('#email', 'test@example.com');
    await p.check('input[name=payment][value=card]'); await p.click('#pay-button'); await p.waitForURL('**/order/*'); await p.click('text=Complete test payment'); await p.waitForTimeout(600); await s('order-confirmed');
    await p.click('summary:has-text("every week")'); await p.click('button:has-text("Make it weekly")'); await p.waitForURL('**/weekly/*'); await s('weekly-order');
    await p.goto(`${base}/catering`); await p.click('button:has-text("Send catering")'); await p.waitForSelector('[data-error-summary]'); await s('catering-errors');
    await p.goto(`${base}/delivery?postal=K1A0B1`); await s('delivery-too-far');
    await c.close();
  }
  async function adminShots(w) {
    const c = await context(w); const p = await c.newPage();
    await p.goto(`${base}/admin/login`); await shoot(p, 'phase-3-admin', 'sign-in', w);
    await p.fill('#email', 'owner@example.com'); await p.fill('#password', 'demo password only'); await p.click('button:has-text("Sign in")'); await p.waitForURL('**/admin');
    const order = await p.getAttribute('article a', 'href'); await p.goto(`${base}/admin/menu`); admin['dish-pack'] = await p.locator('a[href^="/admin/menu/"]:has-text("Demo family pack")').first().getAttribute('href'); await p.goto(`${base}/admin/delivery`); const delivery = await p.locator('ol a[href^="/admin/orders/"]').first().getAttribute('href', { timeout: 2000 }).catch(() => null);
    await pages('phase-3-admin', { ...admin, order, ...(delivery ? { 'order-courier': delivery } : {}) }, w, c); await c.close();
  }
  const want = (n) => !only || only === n;
  await Promise.all(WIDTHS.map(async (w) => {
    if (want('customer')) { const c = await context(w); await pages('phase-2-customer', customer, w, c); await c.close(); }
    if (want('admin')) await adminShots(w).catch((e) => problems.push(`admin ${w}: ${e.message.split('\n')[0]}`));
  }));
  // One at a time: side by side, they compete for the last places in a time window.
  if (want('states')) for (const w of WIDTHS) await states(w).catch((e) => problems.push(`states ${w}: ${e.message.split('\n')[0]}`));
  if (want('emails')) {
    const box = path.join(__dirname, '..', 'storage', 'outbox'); const files = fs.existsSync(box) ? fs.readdirSync(box).sort().reverse() : [];
    const c = await context(640);
    for (const [name, m] of Object.entries({ received: /-received\.html/, confirmed: /-is-confirmed-for/, ready: /ready-for-pickup/, 'on-its-way': /on-its-way/, cancelled: /cancelled/, reminder: /Tomorrow-your/, 'new-order-for-owner': /-New-order/, 'cook-sheet': /[Cc]ook/ })) {
      const f = files.find((x) => m.test(x)); if (!f) { problems.push(`no ${name} email in storage/outbox`); continue; }
      const p = await c.newPage(); await p.route('**/img/logo.png', (r) => r.fulfill({ path: path.join(__dirname, '..', 'public/img/logo.png') })); await p.setContent(fs.readFileSync(path.join(box, f), 'utf8')); await shoot(p, 'phase-5-emails', name, 640); await p.close();
    }
  }
  await browser.close();

  const phases = fs.readdirSync(root).filter((d) => fs.statSync(path.join(root, d)).isDirectory()).sort();
  let html = '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Mitzie\'s screenshots</title><style>body{font:16px system-ui;margin:24px;background:#f4f4f2}section{margin:0 0 32px}.r{display:flex;gap:16px;align-items:flex-start;overflow-x:auto}figure{margin:0;background:#fff;padding:8px}img{display:block;height:520px;width:auto;max-width:none;object-fit:cover;object-position:top}figcaption{padding:6px 0 0}</style><h1>Mitzie\'s Jerk Kitchen: every screen</h1><p>Orders, names and dates are made up for testing. Click a picture for full size.</p>';
  for (const ph of phases) {
    const names = {}; for (const f of fs.readdirSync(path.join(root, ph)).sort()) { const m = f.match(/^(.*)-(\d+)\.png$/); if (m) (names[m[1]] = names[m[1]] || []).push([Number(m[2]), f]); }
    html += `<h2>${ph}</h2>`;
    for (const [n, fs2] of Object.entries(names)) html += `<section><h3>${n}</h3><div class="r">${fs2.sort((a, b) => a[0] - b[0]).map(([w, f]) => `<figure><a href="${ph}/${f}"><img loading="lazy" src="${ph}/${f}" alt="${n} at ${w}px"></a><figcaption>${w}px</figcaption></figure>`).join('')}</div></section>`;
  }
  fs.writeFileSync(path.join(root, 'index.html'), html);
  console.log(problems.length ? `Problems:\n${problems.join('\n')}` : 'All good.');
})().catch((e) => { console.error(e); process.exit(1); });
