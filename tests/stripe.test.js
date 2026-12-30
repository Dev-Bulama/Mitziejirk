'use strict';
// Runs the real-Stripe code path against a stand-in library. It proves what we send and how we react, not that Stripe accepts it.
const test = require('node:test');
const assert = require('node:assert/strict');

const calls = []; const intents = new Map(); const fails = new Set(); let n = 0;
const act = (name, args, result) => { calls.push({ name, args }); if (fails.has(name)) throw new Error(`stand-in: ${name} failed`); return result(); };
const client = {
  paymentIntents: {
    create: async (...a) => act('create', a, () => { n += 1; const pi = { id: `pi_${n}`, client_secret: `pi_${n}_secret`, status: 'requires_payment_method', amount: a[0].amount, amount_received: 0 }; intents.set(pi.id, pi); return pi; }),
    retrieve: async (id) => act('retrieve', [id], () => intents.get(id)),
    cancel: async (id) => act('cancel', [id], () => { const pi = intents.get(id); if (!pi.status.startsWith('requires')) throw new Error('cannot cancel'); pi.status = 'canceled'; return pi; })
  },
  refunds: { create: async (...a) => act('refund', a, () => ({ id: `re_${calls.length}` })) }
};
const Real = require('stripe');
require.cache[require.resolve('stripe')].exports = Object.assign(() => client, { webhooks: (Real.default || Real).webhooks });

let db; let orders; let repo; let sched; let server; let base; let P; let day; const start = '13:00';
test.before(async () => {
  db = await require('./helpers')('stripe', { STRIPE_SECRET_KEY: 'stand-in', STRIPE_PUBLISHABLE_KEY: 'pk_stand_in' });
  orders = require('../services/orders'); repo = require('../repositories/orders'); sched = require('../services/scheduling');
  P = Object.fromEntries((await require('../repositories/catalog').products()).map((p) => [p.slug, p]));
  const hours = await require('../repositories/schedule').hours();
  day = Array.from({ length: 12 }, (_, i) => sched.addDays(sched.today(new Date()), i + 3)).find((d) => hours.find((h) => h.weekday === sched.weekday(d)).delivery);
  server = require('../app').listen(0); await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); server.closeAllConnections(); await db.pool.end(); });
test.beforeEach(() => { calls.length = 0; fails.clear(); });

const place = () => orders.place({ date: day, start, method: 'pickup', items: [{ productId: P.oxtail.id, sizeId: P.oxtail.sizes[0].id, spice: '', options: [], qty: 1 }], name: 'Test Person', email: 'test@example.com', phone: '4165550100', payment: 'card', tip: '0' });
const pay = (o) => Object.assign(intents.get(o.payment_ref), { status: 'succeeded', amount_received: o.total_cents });
const named = (name) => calls.filter((c) => c.name === name);
const pending = async () => (await db.one("SELECT COUNT(*) AS n FROM orders WHERE status='pending_payment'")).n;

test('a card order asks Stripe for the exact total in Canadian cents, once', async () => {
  const o = await place(); const [[body, opts]] = named('create').map((c) => c.args);
  assert.equal(body.amount, o.total_cents); assert.equal(body.currency, 'cad'); assert.equal(opts.idempotencyKey, `order-${o.token}`);
  assert.equal(o.clientSecret, `${o.payment_ref}_secret`); assert.equal(o.status, 'pending_payment');
});

test('if Stripe is down, the customer is told and the portions are freed', async () => {
  const before = await pending(); fails.add('create');
  await assert.rejects(place(), (e) => e.code === 'payment' && /not been charged/.test(e.message));
  assert.equal(await pending(), before);
});

test('a late webhook does not matter: the order page asks Stripe itself', async () => {
  const o = await place(); pay(o);
  assert.equal((await fetch(`${base}/order/${o.token}`)).status, 200);
  assert.equal((await repo.byId(o.id)).status, 'confirmed');
});

test('the tidy-up job never drops an order whose payment went through', async () => {
  const paid = await place(); const unpaid = await place(); pay(paid);
  await orders.expireHolds(new Date(Date.now() + 16 * 60000));
  assert.equal((await repo.byId(paid.id)).status, 'confirmed');
  assert.equal((await repo.byId(unpaid.id)).status, 'expired'); assert.equal(intents.get(unpaid.payment_ref).status, 'canceled');
});

test('a paying order cannot be cancelled halfway', async () => {
  const o = await place(); intents.get(o.payment_ref).status = 'processing';
  await assert.rejects(orders.cancel(o.id, 'Changed mind'), (e) => e.code === 'cancel');
  assert.equal((await repo.byId(o.id)).status, 'pending_payment');
});

test('cancelling a paid order refunds it, and a failed refund stays on the to-do list', async () => {
  const a = await place(); pay(a); await orders.sync(a);
  assert.equal(await orders.cancel(a.id, 'Test'), 'done');
  const [[body, opts]] = named('refund').map((c) => c.args);
  assert.deepEqual(body, { payment_intent: a.payment_ref, amount: a.total_cents }); assert.match(opts.idempotencyKey, /^refund-\d+$/);
  assert.equal((await repo.byId(a.id)).payment_status, 'refunded');
  const b = await place(); pay(b); await orders.sync(b); fails.add('refund');
  assert.equal(await orders.cancel(b.id, 'Test'), 'failed');
  assert.equal((await repo.byId(b.id)).payment_status, 'refund_due');
  assert.ok((await require('../repositories/admin').todo()).refunds.some((r) => r.order_id === b.id));
});

test('through the website: card needs the script, and turning cards off removes Stripe', async () => {
  const jar = {};
  const go = async (path, body, headers = {}) => { const r = await fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'manual', body: body && new URLSearchParams(body), headers: { ...headers, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } }); for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; } return { status: r.status, text: await r.text() }; };
  const _csrf = (await go('/contact')).text.match(/name="_csrf" value="(\w+)"/)[1];
  await go('/day', { _csrf, date: day, start, method: 'pickup' });
  await go('/cart/add', { _csrf, productId: P.oxtail.id, sizeId: P.oxtail.sizes[0].id, qty: 1 });
  assert.match((await go('/checkout')).text, /data-stripe="pk_stand_in"/);
  const form = { _csrf, name: 'Test', email: 't@example.com', phone: '4165550100', payment: 'card', tip: '0' };
  const before = await pending(); const plain = await go('/checkout', form);
  assert.equal(plain.status, 422); assert.match(plain.text, /card form did not load/); assert.equal(await pending(), before, 'no food is held');
  const json = await go('/checkout', form, { accept: 'application/json' });
  assert.equal(json.status, 200, json.text); assert.match(JSON.parse(json.text).clientSecret, /_secret$/);
  await require('../repositories/settings').set('pay_card', false);
  const off = (await go('/checkout')).text;
  assert.doesNotMatch(off, /data-stripe|value="card"/); assert.match(off, /value="etransfer"/);
});
