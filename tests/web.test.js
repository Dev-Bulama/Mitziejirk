'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const setup = require('./helpers');

let base; let server; let db; const S = {};
/** A tiny browser: keeps cookies, reads the form token. */
function client() {
  const jar = {};
  const go = async (path, opts = {}) => {
    const res = await fetch(base + path, { redirect: 'manual', ...opts, headers: { ...(opts.headers || {}), cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; }
    return { status: res.status, to: res.headers.get('location'), headers: res.headers, text: await res.text() };
  };
  const token = (html) => (html.match(/name="_csrf" value="([a-f0-9]+)"/) || [])[1];
  let csrf;
  return {
    jar, get: go,
    async post(path, data = {}, headers = {}) {
      if (!csrf) csrf = token((await go(path.startsWith('/admin') ? '/admin/login' : '/contact')).text) || token((await go('/admin')).text);
      return go(path, { method: 'POST', body: new URLSearchParams(Object.entries({ _csrf: csrf, ...data }).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]))), headers });
    },
    csrf: () => csrf
  };
}
const login = async (email) => { const c = client(); const r = await c.post('/admin/login', { email, password: 'a long test password' }); assert.equal(r.status, 303); return c; };

test.before(async () => {
  db = await setup('web');
  const bcrypt = require('bcryptjs');
  const hash = await bcrypt.hash('a long test password', 4);
  for (const role of ['owner', 'kitchen', 'driver']) await db.query('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)', [role, `${role}@example.com`, hash, role]);
  Object.assign(S, { sched: require('../services/scheduling'), orders: require('../services/orders'), repo: require('../repositories/orders'), catalog: require('../repositories/catalog'), schedule: require('../repositories/schedule'), customers: require('../repositories/customers'), jobs: require('../services/jobs') });
  S.products = await S.catalog.products();
  const hours = await S.schedule.hours();
  S.days = Array.from({ length: 12 }, (_, i) => S.sched.addDays(S.sched.today(new Date()), i + 2)).filter((d) => { const h = hours.find((x) => x.weekday === S.sched.weekday(d)); return h.is_open && h.delivery; });
  server = require('../app').listen(0);
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); server.closeAllConnections(); await db.pool.end(); });

const dish = (slug) => S.products.find((p) => p.slug === slug);
const start = '13:00';
const place = (extra = {}) => { const p = dish('oxtail'); return S.orders.place({ source: 'phone', date: S.days[0], start, method: 'pickup', items: [{ productId: p.id, sizeId: p.sizes[0].id, spice: '', options: [], qty: 1, notes: '' }], name: 'Test Person', phone: '416 555 0123', email: 'person@example.com', payment: 'pickup', tip: '0', ...extra }); };

test('a customer can order without JavaScript, and prices sent by the browser are ignored', async () => {
  const c = client(); const p = dish('jerk-chicken');
  assert.equal((await c.post('/day', { date: S.days[0], start, method: 'pickup' })).status, 303);
  const add = await c.post('/cart/add', { productId: p.id, sizeId: p.sizes[0].id, spice: 'spicy', qty: 2, price: '1', unit_cents: '1', price_cents: '1' });
  assert.equal(add.status, 303);
  assert.match((await c.get('/checkout')).text, /Jerk Chicken/);
  const r = await c.post('/checkout', { date: S.days[0], start, method: 'pickup', name: 'No Script', email: 'noscript@example.com', phone: '416 555 0100', payment: 'pickup', tip: '0', total: '1' , total_cents: '1' });
  assert.equal(r.status, 303, r.text.replace(/<[^>]+>/g, ' ').slice(0, 1500));
  const o = await S.repo.byToken(r.to.split('/').pop());
  assert.equal(o.subtotal_cents, p.price_cents * 2);
  assert.equal(o.total_cents, Math.round(p.price_cents * 2 * 1.13));
});

test('posts without a valid token, or from another site, are refused', async () => {
  const c = client(); await c.get('/contact');
  assert.equal((await c.get('/cart/add', { method: 'POST', body: new URLSearchParams({ product: 1 }) })).status, 403);
  assert.equal((await c.post('/cart/update', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.post('/cart/update', {}, { origin: 'nonsense' })).status, 403);
});

test('admin pages need a sign-in, and each role sees only its own', async () => {
  const anon = client();
  for (const p of ['/admin', '/admin/orders', '/admin/settings', '/admin/reports.csv']) assert.equal((await anon.get(p)).to, '/admin/login', p);
  assert.equal((await anon.post('/admin/login', { email: 'owner@example.com', password: 'wrong password here' })).status, 401);
  const owner = await login('owner@example.com'); const kitchen = await login('kitchen@example.com'); const driver = await login('driver@example.com');
  for (const p of ['/admin', '/admin/cook-sheet', '/admin/orders', '/admin/orders/new', '/admin/calendar', `/admin/calendar/${S.days[1]}`, '/admin/menu', '/admin/menu/new', '/admin/stock', '/admin/shopping', '/admin/catering', '/admin/delivery', '/admin/customers', '/admin/discounts', '/admin/reports', '/admin/settings']) assert.equal((await owner.get(p)).status, 200, p);
  for (const p of ['/admin', '/admin/cook-sheet', '/admin/orders']) assert.equal((await kitchen.get(p)).status, 200, p);
  for (const p of ['/admin/settings', '/admin/reports', '/admin/reports.csv', '/admin/customers', '/admin/menu', '/admin/delivery', '/admin/orders/new']) assert.equal((await kitchen.get(p)).status, 403, p);
  assert.equal((await driver.get('/admin/delivery')).status, 200);
  for (const p of ['/admin/orders', '/admin/cook-sheet', '/admin/customers', '/admin/settings']) assert.equal((await driver.get(p)).status, 403, p);

  const o = await place();
  assert.equal((await driver.get(`/admin/orders/${o.id}`)).status, 404, 'a driver cannot open an order that is not theirs');
  for (const a of ['refund', 'cancel', 'paid', 'move']) assert.equal((await kitchen.post(`/admin/orders/${o.id}/${a}`)).status, 403, a);
  assert.equal((await kitchen.post(`/admin/orders/${o.id}/advance`, { from: 'confirmed' })).status, 303);
  assert.equal((await S.repo.byId(o.id)).status, 'cooking');
  await kitchen.post(`/admin/orders/${o.id}/advance`, { from: 'confirmed' });
  assert.equal((await S.repo.byId(o.id)).status, 'cooking', 'a second tap on an old page does nothing');

  await owner.post('/admin/settings/staff/toggle', { id: (await db.one("SELECT id FROM users WHERE role='kitchen'")).id, on: 0 });
  assert.equal((await kitchen.get('/admin')).to, '/admin/login', 'switched-off staff are signed out at once');
  assert.equal((await owner.get('/admin?return=//evil.example')).status, 200);
  assert.equal((await owner.post(`/admin/orders/${o.id}/driver`, { driver: '', return: '//evil.example' })).to, `/admin/orders/${o.id}`);
});

test('the owner can change the menu, stock, calendar and settings, and the shop follows', async () => {
  const owner = await login('owner@example.com'); const shopper = client(); const p = dish('curry-goat'); const day = S.days[1];
  const form = { name: 'Curry Goat', description: 'Test', price: '21.50', category_id: p.category_id, size_name: ['Regular', 'Large'], size_add: ['', '3.50'], size_portions: ['1', '2'], days: ['1', '2', '3', '4', '5', '6'], is_visible: '1', image_alt: 'Curry goat', daily_limit: '' };
  assert.equal((await owner.post(`/admin/menu/${p.id}?_csrf=${owner.csrf()}`, { ...form, price: 'abc' })).status, 422);
  assert.equal((await owner.post(`/admin/menu/${p.id}?_csrf=${owner.csrf()}`, form)).status, 303);
  assert.match((await shopper.get('/menu/curry-goat')).text, /\$21\.50/);
  await owner.post('/admin/stock', { date: day, [`limit_${p.id}`]: 2 });
  await owner.post('/admin/stock/sold-out', { date: day, product: dish('oxtail').id, on: 1 });
  await shopper.post('/day', { date: day, start, method: 'pickup' });
  assert.match((await shopper.get('/menu/curry-goat')).text, /Only 2 left/);
  assert.match((await shopper.get('/menu/oxtail')).text, /Sold out/i);
  await owner.post(`/admin/calendar/${day}/toggle`, { action: 'close' });
  await assert.rejects(place({ date: day }), /closed|not open/i);
  const booked = await owner.post(`/admin/calendar/${S.days[0]}/toggle`, { action: 'close' });
  assert.equal(booked.status, 409); assert.match(booked.text, /has \d+ orders?</);
  const money = { group: 'Money', hst_basis_points: '13', hst_number: '', tips_enabled: '1' };
  await owner.post('/admin/settings', money);
  assert.equal(Number((await require('../repositories/settings').all()).hst_basis_points), 1300);
  assert.equal((await owner.post('/admin/orders/new', { date: S.days[0], start, method: 'pickup', payment: 'pickup', name: 'Phone Person', phone: '4165550188', [`q_${p.id}_${p.sizes[0].id}`]: 1 })).status, 303);
});

test('photo uploads are checked by content', async () => {
  const owner = await login('owner@example.com'); const cat = dish('oxtail').category_id;
  const send = async (buffer, name) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ name: `Upload ${name}`, price: '5.00', category_id: cat, size_name: 'Regular', days: '1', image_alt: 'A test' })) f.append(k, String(v));
    f.append('photo', new Blob([buffer]), 'photo.jpg');
    return owner.get(`/admin/menu/new?_csrf=${owner.csrf()}`, { method: 'POST', body: f });
  };
  const bad = await send(Buffer.from('<script>alert(1)</script> not a photo'), 'Bad');
  assert.equal(bad.status, 422); assert.match(bad.text, /JPEG, PNG or WebP/);
  const good = await send(require('fs').readFileSync(require('path').join(__dirname, '../public/img/dishes/oxtail-400.jpg')), 'Good');
  assert.equal(good.status, 303);
  const [row] = await db.query("SELECT image_key FROM products WHERE name='Upload Good'");
  assert.equal((await owner.get(`/uploads/${row.image_key.slice(2)}-800.webp`)).status, 200);
});

test('Stripe messages must be signed, and count once', async () => {
  const o = await place({ source: 'web', payment: 'card' });
  const body = JSON.stringify({ id: 'evt_test_1', type: 'payment_intent.succeeded', data: { object: { id: o.payment_ref, amount_received: o.total_cents, metadata: { order_id: String(o.id) } } } });
  const send = (sig) => fetch(`${base}/webhooks/stripe`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'stripe-signature': sig } });
  assert.equal((await send('t=1,v1=bad')).status, 400);
  assert.equal((await S.repo.byId(o.id)).status, 'pending_payment');
  const sig = require('stripe').webhooks.generateTestHeaderString({ payload: body, secret: 'whsec_test_only' });
  const rs = await Promise.all([send(sig), send(sig), send(sig)]);
  assert.ok(rs.every((r) => r.status === 200));
  assert.equal((await S.repo.byId(o.id)).status, 'confirmed');
  assert.equal((await db.one('SELECT COUNT(*) AS n FROM payments WHERE order_id=?', [o.id])).n, 1);
  assert.equal((await db.one('SELECT COUNT(*) AS n FROM notifications_log WHERE dedupe_key LIKE ?', [`confirmed:${o.id}%`])).n, 1, 'one confirmation email');
});

test('orders are private: only the secret link or matching details open them', async () => {
  const o = await place(); const c = client();
  assert.equal((await c.get(`/order/${o.id}`)).status, 404);
  assert.equal((await c.get(`/order/${o.token}`)).status, 200);
  assert.doesNotMatch((await c.post('/track', { number: o.number, contact: 'wrong@example.com' })).to || '', /order/);
});

test('a sign-in link works once', async () => {
  const token = await S.customers.createLoginLink('person@example.com', new Date());
  const c = client();
  assert.equal((await c.get(`/account/open?token=${token}`)).status, 200, 'opening the link alone does not use it up');
  assert.equal((await c.post('/account/open', { token })).to, '/account');
  assert.match((await c.get('/account')).text, /MJ-/);
  assert.equal((await client().post('/account/open', { token })).status, 410);
});

test('scheduled jobs need the key and are safe to run twice', async () => {
  assert.equal((await fetch(`${base}/cron/expire-holds`)).status, 403);
  assert.equal((await fetch(`${base}/cron/expire-holds?key=dev-only-CRON_SECRET`)).status, 200);
  const count = async () => (await db.one('SELECT COUNT(*) AS n FROM notifications_log')).n;
  const noon = new Date(S.sched.toUtc(S.sched.addDays(S.days[0], -1), '20:00'));
  const before = await count();
  await S.jobs.reminders(noon); await S.jobs['cook-sheet'](noon); const once = await count();
  await S.jobs.reminders(noon); await S.jobs['cook-sheet'](noon);
  assert.ok(once > before); assert.equal(await count(), once);
});

test('add-ons, a side in one tap at checkout, and a weekly order, all without JavaScript', async () => {
  const owner = await login('owner@example.com'); const ox = dish('oxtail');
  let r = await owner.post('/admin/menu/choices', { id: 0, name: 'Extras test', min: 0, max: 5, options: 'Extra gravy 1.50', dishes: ox.id }); assert.match((await owner.get('/admin/menu')).text, /could not read the price/);
  r = await owner.post('/admin/menu/choices', { id: 0, name: 'Extras test', min: 0, max: 5, options: 'Extra gravy + 1.50\nPepper sauce', dishes: ox.id }); assert.equal(r.status, 303);
  const g = (await S.catalog.optionGroups()).find((x) => x.name === 'Extras test'); assert.equal(g.max_select, 2);
  const cat = (await S.catalog.categories()).find((c) => c.slug === 'sides-drinks').id;
  const side = await S.catalog.save(0, { category_id: cat, slug: 'test-side', name: 'Test side', description: '', price_cents: 500, compare_at_cents: null, is_visible: 1, is_featured: 0, is_popular: 0, has_spice: 0, image_key: '', image_alt: '', daily_limit: 9, days_cooked: ox.days_cooked, allergens: '', is_extra: 1 }, [{ name: 'Regular', add_cents: 0, portions: 1 }], []);
  const c = client(); assert.match((await c.get('/menu/oxtail')).text, /Extra gravy[\s\S]*\+\$1\.50/);
  await c.post('/cart/add', { productId: ox.id, sizeId: ox.sizes[0].id, qty: 1, options: g.options[0].id });
  assert.match((await c.get('/cart')).text, /Extra gravy \(\+\$1\.50\)/);
  assert.match((await c.get('/checkout')).text, /Test side/);
  r = await c.post('/cart/add', { productId: side, qty: 1, quick: 1, return: '/checkout' }); assert.equal(r.to, '/checkout');
  const page = (await c.get('/checkout')).text; assert.match(page, /Test side/); assert.doesNotMatch(page, /name="quick"/);
  await require('../repositories/settings').set('pay_pickup', true);
  const o = await place(); assert.equal((await c.post(`/order/${o.token}/weekly`, { payment: 'card' })).to, `/order/${o.token}`);
  r = await c.post(`/order/${o.token}/weekly`, { payment: 'pickup' }); assert.match(r.to, /^\/weekly\/[a-f0-9]{40}$/);
  const w = r.to; const date = (await c.get(w)).text.match(/name="date" value="([^"]+)"/)[1]; assert.equal(date, S.sched.addDays(S.days[0], 7));
  await c.post(w, { action: 'skip', date }); assert.notEqual((await c.get(w)).text.match(/name="date" value="([^"]+)"/)[1], date);
  assert.match((await owner.get('/admin/weekly')).text, /Test Person/);
  await c.post(w, { action: 'stop' }); assert.match((await c.get(w)).text, /is stopped/); assert.equal((await c.get(`/weekly/${'0'.repeat(40)}`)).status, 404);
  assert.equal((await (await login('driver@example.com')).get('/admin/weekly')).status, 403);
  // a family pack, from the owner's form to the cook sheet
  const form = { category_id: cat, name: 'Pack test', price: '50', description: 'x', size_name: 'Regular', size_add: '', size_portions: '1', days: [0, 1, 2, 3, 4, 5, 6], daily_limit: '5', part_dish: [ox.id, ''], part_portions: ['3', ''], is_visible: 1 };
  r = await owner.post('/admin/menu/new', { ...form, part_portions: ['', ''] }); assert.match(r.text, /how many portions/);
  r = await owner.post('/admin/menu/new', form); assert.equal(r.status, 303, r.text.slice(0, 200));
  const made = (await S.catalog.products()).find((p) => p.slug === 'pack-test'); assert.deepEqual(made.parts.map((x) => [x.productId, x.portions]), [[ox.id, 3]]);
  assert.match((await c.get('/menu/pack-test')).text, /In this meal[\s\S]*3 x Oxtail/);
});

test('old addresses redirect, unknown ones are a proper 404, and headers are set', async () => {
  const c = client();
  for (const [from, to] of Object.entries({ '/food/bbq-fried-chicken/': '/menu/bbq-chicken', '/contact-us/': '/contact', '/gallery-grid-view/': '/gallery' })) { const r = await c.get(from); assert.equal(r.status, 301); assert.equal(r.to, to); }
  const r = await c.get('/nope'); assert.equal(r.status, 404);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self' https:\/\/js\.stripe\.com/); assert.equal(r.headers.get('x-powered-by'), null);
  assert.equal(new Set((await c.get('/sitemap.xml')).text.match(/<loc>[^<]+/g)).size > 10, true);
});

test('the owner is warned when customers have no way to pay', async () => {
  const settings = require('../repositories/settings'); const owner = await login('owner@example.com'); const old = await settings.all();
  assert.doesNotMatch((await owner.get('/admin')).text, /cannot pay for every order/);
  try {
    await settings.set('pay_card', false); await settings.set('pay_etransfer', false); await settings.set('pay_pickup', false);
    assert.match((await owner.get('/admin')).text, /cannot pay for every order/);
  } finally { for (const k of ['pay_card', 'pay_etransfer', 'pay_pickup']) await settings.set(k, old[k]); }
});

test('a delivery partner can take an order, and the customer gets the tracking link', async () => {
  await db.query('UPDATE users SET is_active=1'); // an earlier test switches the kitchen off
  const owner = await login('owner@example.com'); const driver = await login('driver@example.com'); const kitchen = await login('kitchen@example.com');
  const d = await db.one("SELECT id FROM users WHERE role='driver' LIMIT 1");
  const zone = (await S.schedule.zones()).find((z) => z.is_active);
  const o = await place({ method: 'delivery', items: [{ productId: dish('oxtail').id, sizeId: dish('oxtail').sizes[0].id, spice: '', options: [], qty: 3, notes: '' }], address: { line1: '1 Test St', postal: `${zone.prefixes.split(' ')[0]} 2R7`, dropOff: 'lobby' } });
  const path = `/admin/orders/${o.id}/driver`; const now = () => S.repo.byId(o.id);
  await owner.post(path, { driver: d.id }); assert.equal((await now()).driver_id, d.id);
  assert.match((await driver.get(`/admin/orders/${o.id}`)).text, /Meet in the lobby/);
  await owner.post(path, { driver: 'uber', track: 'https://example.com/t/1?a=1&b=2', cost: '9.50' });
  let x = await now(); assert.deepEqual([x.driver_id, x.courier, x.courier_url, x.courier_cents], [null, 'uber', 'https://example.com/t/1?a=1&b=2', 950]);
  assert.equal((await driver.get(`/admin/orders/${o.id}`)).status, 404, 'the driver no longer sees it');
  for (const track of ['javascript:alert(1)', 'http://example.com/x', 'data:text/html,x', 'nonsense']) await owner.post(path, { driver: 'doordash', track, cost: '1' });
  await owner.post(path, { driver: 'uber', cost: 'lots' }); await owner.post(path, { driver: 'constructor' }); await kitchen.post(path, { driver: 'other' }); await driver.post(path, { driver: 'other' });
  x = await now(); assert.deepEqual([x.courier, x.courier_cents], ['uber', 950], 'bad input or the wrong role changes nothing');
  assert.match((await client().get(`/order/${o.token}`)).text, /href="https:\/\/example\.com\/t\/1\?a=1&amp;b=2"[^>]*>Track your delivery/);
  const report = `from=${o.slot_date}&to=${o.slot_date}`;
  assert.match((await owner.get(`/admin/reports?${report}`)).text, /\$9\.50/); assert.match((await owner.get(`/admin/reports.csv?${report}`)).text, /Uber Direct,9\.50/);
  await owner.post(path, { driver: 'other' }); assert.match((await owner.get(`/admin/reports?${report}`)).text, /1 courier delivery has no cost yet/);
  await owner.post(path, { driver: '' }); x = await now(); assert.deepEqual([x.courier, x.courier_url, x.courier_cents], ['', '', null]);
  const pickup = await place(); await owner.post(`/admin/orders/${pickup.id}/driver`, { driver: 'uber' }); assert.equal((await S.repo.byId(pickup.id)).courier, '');
});
