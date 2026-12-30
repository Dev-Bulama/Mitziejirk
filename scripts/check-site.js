'use strict';
/**
 * Orders food on a running TEST site in a real browser, the way a customer does.
 *   npm run check -- https://staging.mitziesjerkkitchen.ca
 * With OWNER_EMAIL and OWNER_PASSWORD set it also changes settings and the menu as the owner. Use that only on a site you can throw away.
 * It places made-up orders, so it refuses a site that Google may list. Needs Playwright.
 */
const { chromium } = require('playwright');
const base = (process.argv[2] || '').replace(/\/$/, ''); const local = /^https?:\/\/localhost(:|$)/.test(base);
const { OWNER_EMAIL: ownerEmail, OWNER_PASSWORD: ownerPassword, CRON_KEY: cronKey } = process.env;
let failed = 0; const noise = [];
const ok = (what, pass, detail = '') => { if (!pass) failed += 1; console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass || !detail ? '' : `: ${detail}`}`); return pass; };

(async () => {
  if (!/^https?:\/\//.test(base)) throw new Error('Give the address, like https://staging.mitziesjerkkitchen.ca');
  const browser = await chromium.launch();
  const context = async (width) => { const c = await browser.newContext({ viewport: { width, height: 844 }, ignoreHTTPSErrors: local }); c.setDefaultTimeout(12000); c.on('page', (p) => { p.on('pageerror', (e) => noise.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') noise.push(`${p.url()} ${m.text()}`); }); }); return c; };
  const c = await context(390); const p = await c.newPage(); const get = (u, o) => c.request.get(base + u, { maxRedirects: 0, ...o });

  // The server
  const home = await get('/'); const h = home.headers();
  ok('health check', (await (await get('/healthz')).text()) === 'ok');
  ok('test site is hidden from Google', local || /noindex/.test(h['x-robots-tag'] || ''));
  if (!local && !/noindex/.test(h['x-robots-tag'] || '')) throw new Error('This looks like a real site, so no test order is placed. STAGING=1 must be set.');
  ok('security headers', Boolean(h['content-security-policy'] && h['strict-transport-security'] && !h['x-powered-by']));
  if (!local) { const plain = await c.request.get(base.replace('https:', 'http:'), { maxRedirects: 0 }); ok('http goes to https', [301, 302, 307, 308].includes(plain.status()) && /^https:/.test(plain.headers().location || ''), String(plain.status())); }
  const pages = ['/', '/menu', '/menu/oxtail', '/cart', '/delivery', '/catering', '/our-story', '/gallery', '/faq', '/contact', '/track', '/account', '/privacy', '/terms', '/refunds', '/allergens', '/accessibility', '/cookies', '/admin/login'];
  const wrong = []; for (const u of pages) { const r = await p.goto(base + u); if (r.status() !== 200) wrong.push(`${u} ${r.status()}`); const broken = await p.$$eval('img', (l) => l.filter((i) => i.complete && !i.naturalWidth && i.loading !== 'lazy').map((i) => i.src)); wrong.push(...broken); }
  ok(`${pages.length} pages and their pictures`, !wrong.length, wrong.join(', '));
  ok('old links and missing pages', (await get('/food/oxtail/')).headers().location?.endsWith('/menu/oxtail') && (await get('/nothing-here')).status() === 404);
  ok('cookie is protected', (await c.cookies()).every((k) => k.httpOnly && (k.secure || !base.startsWith('https'))));
  ok('scheduled jobs refuse a wrong key', (await get('/cron/reminders?key=wrong')).status() === 403);

  // The owner
  const o = ownerEmail && ownerPassword ? await (await context(1280)).newPage() : null;
  const press = async (page, target) => { await Promise.all([page.waitForEvent('load'), target.click()]); };
  const says = async (page) => (await page.locator('.notice').allInnerTexts()).join(' | ');
  if (o) {
    await o.goto(`${base}/admin/login`); await o.fill('#email', ownerEmail); await o.fill('#password', ownerPassword); await press(o, o.locator('button:has-text("Sign in")')); ok('owner signs in', /\/admin$/.test(o.url()), o.url());
    ok('owner is told customers cannot pay yet', /cannot pay/.test(await o.innerText('main')));
    await o.goto(`${base}/admin/settings`); await o.fill('#f_etransfer_email', 'pay@example.com'); await o.check('input[name=pay_pickup]'); await press(o, o.locator('button:has-text("Save payment")')); ok('settings save', /saved/.test(await says(o)), await says(o));
    const dish = async (name, price, more) => { await o.goto(`${base}/admin/menu/new`); await o.fill('[name=name]', name); await o.fill('[name=price]', price); await o.fill('[name=description]', 'For testing.'); await o.selectOption('[name=category_id]', { index: 1 }); await o.check('[name=is_visible]'); await more(); await press(o, o.locator('main form button.btn-red').last()); ok(`owner adds ${name}`, /\/admin\/menu/.test(o.url()) && !(await o.locator('.notice-error').count()), await says(o)); };
    const photo = await require('sharp')({ create: { width: 900, height: 700, channels: 3, background: '#a52' } }).jpeg().toBuffer();
    await dish('Test drink', '3.00', async () => { await o.check('[name=is_extra]'); await o.fill('[name=image_alt]', 'Test picture'); await o.setInputFiles('[name=photo]', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: photo }); });
    await dish('Test family pack', '60.00', async () => { await o.selectOption('#pd0', { label: 'Oxtail' }); await o.fill('#pp0', '2'); await o.selectOption('#pd1', { label: 'Jerk Chicken' }); await o.fill('#pp1', '3'); });
    await o.goto(`${base}/admin/menu`); const f = o.locator('form', { has: o.locator('#gn0') }); await f.locator('#gn0').fill('Add-ons'); await f.locator('#go0').fill('Extra gravy + 1.50\nExtra rice + 4.00'); await f.getByLabel('Oxtail', { exact: true }).check(); await press(o, f.locator('button')); ok('owner saves add-ons', /saved/.test(await says(o)), await says(o));
    ok('uploaded photo is served', (await p.goto(`${base}/menu/test-drink`)).ok() && await p.locator('main img').first().evaluate((i) => i.decode().then(() => i.naturalWidth > 0, () => false)));
  }

  // The customer
  const time = async () => { const v = await p.$eval('#start-c', (el) => [...el.options].find((x) => x.value && !x.disabled)?.value || ''); if (!v) throw new Error('No open time to order for'); await p.selectOption('#start-c', v); await p.waitForTimeout(700); };
  const person = async () => { await p.fill('#name', 'Test Person'); await p.fill('#phone', '416 555 0100'); await p.fill('#email', 'test@example.com'); };
  const addOxtail = async () => {
    await p.goto(`${base}/menu/oxtail`);
    const away = p.locator('main button:has-text("Switch to")'); if (await away.count()) { await away.first().click(); await p.waitForTimeout(900); }
    if (o) await p.locator('main input[name=options]').first().check();
    await p.locator('main .dish-buy .btn-red').click(); await p.waitForURL('**/cart');
  };
  await addOxtail(); ok('dish goes in the cart', /Oxtail/.test(await p.innerText('main')));
  if (o) ok('add-on price shows in the cart', /Extra gravy \(\+\$1\.50\)/.test(await p.innerText('main')));
  await p.goto(`${base}/checkout`); await p.locator('#pay-button, main a[href^="tel:"]').first().waitFor();
  const ways = await p.$$eval('input[name=payment]', (l) => l.map((i) => i.value)); console.log(`     ways to pay: ${ways.join(', ') || 'none yet. The owner must save an e-Transfer email in Settings'}`);
  const orderUrls = [];
  if (ways.includes('etransfer')) {
    await person();
    if (o) { await p.locator('button[name=quick]').first().click(); await p.waitForTimeout(900); ok('drink added at checkout, typed details kept', /Test drink/.test(await p.innerText('#live-summary')) && (await p.inputValue('#name')) === 'Test Person'); }
    await time(); await p.check('input[name=payment][value=etransfer]'); await p.click('#pay-button'); await p.waitForURL('**/order/*'); orderUrls.push(p.url());
    ok('e-Transfer order placed', /send your e-Transfer/.test(await p.innerText('h1')), await p.innerText('h1'));
    ok('calendar file', (await c.request.get(`${p.url()}/calendar.ics`)).ok());
    if (o) {
      await o.goto(`${base}/admin`); await press(o, o.locator('button:has-text("Money arrived")')); await p.reload(); ok('owner confirms the money, customer sees it', /See you/.test(await p.innerText('h1')), await p.innerText('h1'));
      const number = (await p.innerText('main')).match(/MJ-\w+/)[0]; await o.goto(`${base}/admin/orders`); const link = o.locator(`a:has-text("${number}")`).first(); await press(o, (await link.count()) ? link : o.locator('a[href^="/admin/orders/"]:has-text("Test Person")').first());
      await p.click('summary:has-text("every week")'); await p.click('button:has-text("Make it weekly")'); await p.waitForURL('**/weekly/*'); ok('weekly order set up', /Every \w+day/.test(await p.innerText('h1'))); const before = await p.innerText('main');
      await press(p, p.locator('button:has-text("Skip")')); ok('a week can be skipped', (await p.innerText('main')) !== before); await press(p, p.locator('button:has-text("Stop for good")')); ok('weekly order stopped', /is stopped/.test(await p.innerText('main')));
      const seen = []; for (const b of ['Start cooking', 'Ready', 'Picked up']) { const x = o.locator('main button.btn-red', { hasText: b }).first(); seen.push(await x.count()); if (await x.count()) await press(o, x); }
      await p.goto(orderUrls[0]); ok('kitchen steps reach the customer', /All done/.test(await p.innerText('h1')), `${seen} ${await p.innerText('h1')}`);
      await o.click('summary:has-text("Give a refund")'); await o.fill('#amount', '2.00'); await o.fill('#why', 'Test'); await press(o, o.locator('details[open] button')); ok('partial refund recorded', /You need to send this/.test(await o.innerText('main')));
      // A pack, delivered
      await p.goto(`${base}/menu/test-family-pack`); await p.locator('main .dish-buy .btn-red').click(); await p.waitForURL('**/cart'); await p.goto(`${base}/checkout`);
      await p.locator('#live-cwhen').getByText('Delivery', { exact: true }).first().click(); await p.waitForTimeout(900); await time(); await person(); await p.fill('#postal', 'M8Z 2R7'); await p.fill('#line1', '1 Test Street'); await p.waitForTimeout(900);
      await p.check('input[name=payment][value=etransfer]'); await p.click('#pay-button'); await p.waitForURL('**/order/*', { timeout: 6000 }).catch(() => {}); if (!/\/order\//.test(p.url()) && await p.locator('#pay-button').count()) { console.log(`     ${(await p.locator('#error-box').innerText()).replace(/\n+/g, ' ')}`); await p.click('#pay-button'); await p.waitForURL('**/order/*'); }
      ok('family pack for delivery placed', /Deliver to/.test(await p.innerText('main')));
    }
    await p.click('summary:has-text("Cancel this order")'); await p.locator('details[open] button').last().click(); await p.waitForTimeout(1200); ok('customer cancels, food is released', /cancelled/i.test(await p.innerText('h1')), await p.innerText('h1'));
  }
  if (o && ways.includes('pickup')) { await addOxtail(); await p.goto(`${base}/checkout`); await time(); await person(); await p.check('input[name=payment][value=pickup]'); await p.click('#pay-button'); await p.waitForURL('**/order/*'); ok('pay at pickup order', /See you/.test(await p.innerText('h1')), await p.innerText('h1')); }
  if (o) { const bad = []; for (const u of ['', '/cook-sheet', '/orders', '/orders/new', '/calendar', '/stock', '/weekly', '/menu', '/shopping', '/catering', '/delivery', '/customers', '/discounts', '/reports', '/settings']) { const r = await o.goto(`${base}/admin${u}`); if (r.status() !== 200) bad.push(`${u} ${r.status()}`); } ok('every owner page opens', !bad.length, bad.join(', ')); }
  await p.goto(`${base}/catering`); await p.click('button:has-text("Send catering")'); await p.waitForTimeout(800); ok('catering form explains missing answers', await p.locator('[data-error-summary]').count() > 0);
  if (cronKey) for (const j of ['expire-holds', 'reminders', 'cook-sheet']) { const r = await get(`/cron/${j}`, { headers: { 'x-cron-key': cronKey } }); ok(`job ${j}`, r.ok(), `${r.status()}`); console.log(`     ${await r.text()}`); }
  const real = noise.filter((x) => !/nothing-here|status of 422/.test(x)); ok('no script or loading errors', !real.length, [...new Set(real)].slice(0, 5).join('\n     '));
  await browser.close(); console.log(failed ? `\n${failed} failed` : '\nEverything passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(`\nStopped: ${e.message}`); process.exit(1); });
