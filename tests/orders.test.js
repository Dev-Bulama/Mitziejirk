'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let db, orders, sched, avail, repo, settings, schedule, P;
const NOW = new Date('2027-01-04T15:00:00Z'); // Monday 10am in Toronto
const FRI = '2027-01-08';

test.before(async () => {
  db = await require('./helpers')('orders');
  orders = require('../services/orders'); sched = require('../services/scheduling'); avail = require('../services/availability');
  repo = require('../repositories/orders'); settings = require('../repositories/settings'); schedule = require('../repositories/schedule');
  P = Object.fromEntries((await require('../repositories/catalog').products()).map((p) => [p.slug, p]));
});
test.after(() => db.pool.end());

const item = (slug, { size = 'Regular', qty = 1, spice, ...x } = {}) => ({ productId: P[slug].id, sizeId: P[slug].sizes.find((s) => s.name === size).id, qty, spice: P[slug].has_spice ? spice || 'mild' : '', options: [], ...x });
const input = (o = {}) => ({ date: FRI, start: '13:00', method: 'pickup', items: [item('oxtail')], name: 'Test Person', email: 'test@example.com', phone: '4165550100', payment: 'card', tip: '0', ...o });
const left = async (slug, date, now = NOW) => (await avail.build({ now, from: date, to: date })).days[0].dishes[P[slug].id].left;
const code = (c) => (e) => { assert.equal(e.code, c, e.stack); return true; };

test('server enforces lead time, Saturday delivery and Sunday', async () => {
  const start = sched.toUtc(FRI, '13:00');
  await assert.rejects(orders.place(input(), new Date(start - 24 * 3600000 + 60000)), code('lead'));
  assert.ok(await orders.place(input(), new Date(start - 24 * 3600000)));
  await assert.rejects(orders.place(input({ date: '2027-01-09', method: 'delivery', address: { line1: '1 A St', postal: 'M8Z 2R7' } }), NOW), code('method'));
  await assert.rejects(orders.place(input({ date: '2027-01-10' }), NOW), code('closed'));
});

test('two customers buying the last oxtail at once: exactly one succeeds', async () => {
  const date = '2027-01-11';
  await schedule.setStock(date, P.oxtail.id, 1);
  // Different windows too, so only the dish lock can protect the last portion.
  const tries = ['13:00', '13:00', '14:00', '15:00', '16:00', '17:00', '14:00', '15:00', '16:00', '17:00', '12:00', '18:00'].map((start) => orders.place(input({ date, start }), NOW));
  const r = await Promise.allSettled(tries);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  for (const x of r.filter((y) => y.status === 'rejected')) assert.equal(x.reason.code, 'stock', x.reason.stack);
  assert.equal(await left('oxtail', date), 0);
});

test('the last place in a window goes to one customer', async () => {
  const date = '2027-01-12';
  await schedule.setWindowLimit(date, '13:00', 1);
  const r = await Promise.allSettled(['oxtail', 'jerk-pork', 'curry-goat'].map((s) => orders.place(input({ date, items: [item(s)] }), NOW)));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  for (const x of r.filter((y) => y.status === 'rejected')) assert.equal(x.reason.code, 'window_full');
});

test('an expired hold returns its portions', async () => {
  const date = '2027-01-13';
  const o = await orders.place(input({ date, items: [item('oxtail', { qty: 4 })] }), NOW);
  assert.equal(await left('oxtail', date), 16);
  assert.equal(await left('oxtail', date, new Date(NOW.getTime() + 14 * 60000)), 16);
  const later = new Date(NOW.getTime() + 15 * 60000);
  assert.equal(await left('oxtail', date, later), 20, 'free as soon as it expires, without waiting for the job');
  await orders.expireHolds(later); await orders.expireHolds(later);
  assert.equal((await repo.byId(o.id)).status, 'expired');
});

test('prices from the browser are ignored', async () => {
  const o = await orders.place(input({ items: [{ ...item('oxtail', { size: 'Large' }), unitCents: 1, price: 1, price_cents: 1 }], total: 1 }), NOW);
  assert.deepEqual([o.subtotal_cents, o.tax_cents, o.total_cents], [2549, 331, 2880]);
  await assert.rejects(orders.place(input({ shownTotal: '100' }), NOW), code('total'));
});

test('totals with delivery, discount, tip and HST', async () => {
  await db.query("INSERT INTO discount_codes (code,type,value,max_uses) VALUES ('WARM10','percent',10,1)");
  const o = await orders.place(input({ method: 'delivery', address: { line1: '1 Test St', postal: 'm8z2r7' }, items: [item('oxtail', { size: 'Large' }), item('jerk-chicken', { qty: 2 })], code: 'warm10', tip: 'custom:6.00' }), NOW);
  assert.deepEqual([o.subtotal_cents, o.discount_cents, o.delivery_cents, o.tax_cents, o.tip_cents, o.total_cents], [5547, 555, 500, 714, 600, 6806]);
  await assert.rejects(orders.place(input({ code: 'WARM10' }), NOW), code('code'));
});

test('delivery needs a zone and its minimum', async () => {
  const d = (postal, items = [item('oxtail')]) => input({ method: 'delivery', address: { line1: '1 Test St', postal }, items });
  await assert.rejects(orders.place(d('M5V 1A1'), NOW), code('postal'));
  await assert.rejects(orders.place(d('M8Z 2R7'), NOW), code('minimum'));
});

test('the same Stripe webhook twice makes one paid order', async () => {
  const o = await orders.place(input({ date: '2027-01-14' }), NOW);
  // Holds are judged on the real clock inside the webhook, so make this one live.
  await db.query('UPDATE orders SET hold_expires_at=? WHERE id=?', [new Date(Date.now() + 9e5), o.id]);
  const event = { id: 'evt_1', type: 'payment_intent.succeeded', data: { object: { id: o.payment_ref, amount_received: o.total_cents, metadata: {} } } };
  await Promise.all([orders.handleEvent(event), orders.handleEvent(event)]);
  assert.equal(await orders.handleEvent(event), 'repeat');
  await orders.handleEvent({ ...event, id: 'evt_2' }); // same payment, new event id
  const after = await repo.byId(o.id);
  assert.deepEqual([after.status, after.payment_status], ['confirmed', 'paid']);
  assert.equal((await db.query('SELECT * FROM payments WHERE order_id=?', [o.id])).length, 1);
  assert.equal((await db.query('SELECT * FROM notifications_log WHERE dedupe_key IN (?,?)', [`confirmed:${o.id}`, `owner-new:${o.id}`])).length, 2);
});

test('paying after the hold ended: kept if it still fits, refunded if not', async () => {
  const date = '2027-01-15';
  const late = new Date(NOW.getTime() + 20 * 60000);
  const pay = (o) => orders.markPaid(o.id, { provider: 'stripe', reference: `pi_${o.id}`, amountCents: o.total_cents }, late);
  const a = await orders.place(input({ date }), NOW);
  assert.equal(await pay(a), 'confirmed');
  await schedule.setStock(date, P.oxtail.id, 2);
  const b = await orders.place(input({ date }), NOW);
  const c = await orders.place(input({ date }), late); // takes the portion b let go
  assert.ok(c);
  assert.equal(await pay(b), 'too_late');
  const after = await repo.byId(b.id);
  assert.deepEqual([after.status, after.payment_status, after.refunded_cents], ['cancelled', 'refunded', b.total_cents]);
});

test('e-Transfer waits, then the owner confirms it', async () => {
  const o = await orders.place(input({ payment: 'etransfer' }), NOW);
  assert.deepEqual([o.status, o.payment_status], ['pending_payment', 'awaiting_transfer']);
  assert.equal(o.hold_expires_at - NOW, 120 * 60000);
  await orders.markPaid(o.id, { provider: 'etransfer', reference: o.number, amountCents: o.total_cents }, NOW);
  assert.equal((await repo.byId(o.id)).status, 'confirmed');
  assert.equal(await orders.cancel(o.id, 'Changed plans'), 'by_hand');
  assert.equal((await repo.byId(o.id)).payment_status, 'refund_due');
});

test('refunds cannot exceed what was paid, even at the same moment', async () => {
  const o = await orders.place(input(), NOW);
  await orders.markPaid(o.id, { provider: 'stripe', reference: `pi_${o.id}`, amountCents: o.total_cents }, NOW);
  const r = await Promise.allSettled([1, 2, 3].map(() => orders.refund(o.id, Math.ceil(o.total_cents / 2) + 1, 'x')));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal((await repo.byId(o.id)).payment_status, 'partly_refunded');
});

test('moving an order uses the same rules and frees the old day', async () => {
  const o = await orders.place(input({ date: '2027-01-14', payment: 'pickup', items: [item('curry-goat', { qty: 3 })] }), NOW);
  await assert.rejects(orders.reschedule(o.id, '2027-01-17', '13:00', { now: NOW }), code('closed'));
  await orders.reschedule(o.id, '2027-01-15', '14:00', { now: NOW });
  assert.deepEqual([await left('curry-goat', '2027-01-14'), await left('curry-goat', '2027-01-15')], [20, 17]);
});

test('editing a dish later never changes an old order', async () => {
  const o = await orders.place(input({ payment: 'pickup', items: [item('jerk-pork')] }), NOW);
  await db.query("UPDATE products SET name='Renamed', price_cents=9999 WHERE id=?", [P['jerk-pork'].id]);
  const after = await repo.byId(o.id);
  assert.deepEqual([after.items[0].name, after.items[0].unit_cents, after.total_cents], ['Jerk Pork', 1499, o.total_cents]);
  await db.query("UPDATE products SET name='Jerk Pork', price_cents=1499 WHERE id=?", [P['jerk-pork'].id]);
});
