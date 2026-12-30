'use strict';
// Add-ons, extras at checkout, family packs, weekly orders and Uber Direct booking.
Object.assign(process.env, { UBER_CLIENT_ID: 'id', UBER_CLIENT_SECRET: 'secret', UBER_CUSTOMER_ID: 'cust' });
const test = require('node:test');
const assert = require('node:assert/strict');
const NOW = new Date('2027-01-04T15:00:00Z'); // Monday 10am in Toronto
const FRI = '2027-01-08';
let db; let orders; let avail; let repo; let settings; let schedule; let catalog; let cart; let weekly; let couriers; let jobs; let P; let pack; let addons;

const realFetch = global.fetch; const uber = { calls: [], reply: {} };
/** Stands in for Uber. */
global.fetch = async (url, o = {}) => {
  const u = String(url); if (!u.includes('uber.com')) return realFetch(url, o);
  if (u.includes('/oauth/')) return Response.json({ access_token: 't', expires_in: 3600 });
  const path = `${o.method} ${u.split('/customers/cust')[1]}`; const body = o.body ? JSON.parse(o.body) : null; uber.calls.push({ path, body });
  const kind = path === 'POST /delivery_quotes' ? 'quote' : path === 'POST /deliveries' ? 'create' : path.endsWith('/cancel') ? 'cancel' : 'get';
  const r = uber.reply[kind]; if (r === 'down') throw new Error('down'); if (r?.status >= 400) return Response.json({ message: r.message }, { status: r.status });
  return Response.json(r || { quote: { id: 'q1', fee: 950, currency: 'cad' }, create: { id: 'del_1', fee: 950, status: 'pending', tracking_url: 'https://www.ubereats.com/t/1' }, get: { id: 'del_1', status: 'pending' }, cancel: { status: 'canceled' } }[kind]);
};
const count = (path) => uber.calls.filter((c) => c.path === path).length;

const load = async () => { P = Object.fromEntries((await catalog.products()).map((p) => [p.slug, p])); };
const packRow = () => ({ category_id: P.oxtail.category_id, slug: 'test-pack', name: 'Test pack', description: '', sort: 0, is_visible: 1, is_popular: 0, is_featured: 0, has_spice: 0, price_cents: 6000, compare_at_cents: null, image_key: '', image_alt: '', daily_limit: 5, days_cooked: P.oxtail.days_cooked, allergens: '', is_extra: 0 });
test.before(async () => {
  db = await require('./helpers')('extras');
  orders = require('../services/orders'); avail = require('../services/availability'); repo = require('../repositories/orders'); settings = require('../repositories/settings'); schedule = require('../repositories/schedule');
  catalog = require('../repositories/catalog'); cart = require('../services/cart'); weekly = require('../services/weekly'); couriers = require('../services/couriers'); jobs = require('../services/jobs');
  await load();
  pack = await catalog.save(0, packRow(), [{ name: 'Regular', add_cents: 0, portions: 1 }], [], [{ productId: P.oxtail.id, portions: 2 }, { productId: P['jerk-pork'].id, portions: 3 }]);
  addons = await catalog.saveGroup(0, { name: 'Test add-ons', min: 0, max: 2 }, [{ name: 'Extra gravy', add_cents: 150 }, { name: 'Extra rice', add_cents: 400 }, { name: 'Pepper sauce', add_cents: 0 }], [P.oxtail.id, P['jerk-pork'].id]);
  await load();
});
test.after(() => db.pool.end());

const item = (slug, x = {}) => ({ productId: P[slug].id, sizeId: P[slug].sizes[0].id, qty: 1, spice: P[slug].has_spice ? 'mild' : '', options: [], notes: '', ...x });
const input = (o = {}) => ({ date: FRI, start: '13:00', method: 'pickup', items: [item('oxtail')], name: 'Test Person', email: 'test@example.com', phone: '4165550100', payment: 'pickup', tip: '0', ...o });
const left = async (slug, date) => (await avail.build({ now: NOW, from: date, to: date })).days[0].dishes[P[slug].id].left;
const code = (c) => (e) => { assert.equal(e.code, c, e.stack); return true; };

test('add-ons raise the price, are copied to the order, and keep to their limit', async () => {
  const [gravy, rice, sauce] = P.oxtail.groups.find((g) => g.id === addons).options;
  const o = await orders.place(input({ items: [item('oxtail', { qty: 2, options: [gravy.id, rice.id] })] }), NOW);
  assert.equal(o.subtotal_cents, 2 * (P.oxtail.price_cents + P.oxtail.sizes[0].add_cents + 550));
  assert.deepEqual(o.items[0].options.map((x) => [x.name, x.add_cents]), [['Extra gravy', 150], ['Extra rice', 400]]);
  await assert.rejects(orders.place(input({ items: [item('oxtail', { options: [gravy.id, rice.id, sauce.id] })] }), NOW), code('items'));
  assert.ok(P['jerk-pork'].groups.some((g) => g.id === addons), 'one list serves several dishes');
});

test('a pack uses the portions of every dish inside it, and gives them back', async () => {
  const date = '2027-01-11'; const pork = await left('jerk-pork', date);
  await schedule.setStock(date, P.oxtail.id, 5);
  assert.equal(await left('test-pack', date), 2, 'limited by oxtail: 5 portions, 2 in each pack');
  const o = await orders.place(input({ date, items: [item('test-pack', { qty: 2 })] }), NOW);
  assert.deepEqual([await left('oxtail', date), await left('jerk-pork', date), await left('test-pack', date)], [1, pork - 6, 0]);
  await assert.rejects(orders.place(input({ date, items: [item('test-pack')] }), NOW), code('stock'));
  await assert.rejects(orders.place(input({ date, items: [item('oxtail', { qty: 2 })] }), NOW), code('stock'));
  const sheet = await repo.cookSheet(date);
  assert.equal(sheet.dishes.find((d) => d.name === P.oxtail.name).portions, 4);
  await catalog.save(pack, packRow(), [{ id: P['test-pack'].sizes[0].id, name: 'Regular', add_cents: 0, portions: 1 }], [], [{ productId: P.oxtail.id, portions: 1 }]);
  assert.equal(await left('oxtail', date), 1, 'changing a pack never changes what was already sold');
  await orders.cancel(o.id, 'test');
  assert.equal(await left('oxtail', date), 5);
  await catalog.save(pack, packRow(), [{ id: P['test-pack'].sizes[0].id, name: 'Regular', add_cents: 0, portions: 1 }], [], [{ productId: P.oxtail.id, portions: 2 }, { productId: P['jerk-pork'].id, portions: 3 }]);
  await load();
});

test('packs and single dishes bought at once never oversell the dish they share', async () => {
  const date = '2027-01-12'; await schedule.setStock(date, P.oxtail.id, 3);
  const tries = Array.from({ length: 10 }, (_, i) => orders.place(input({ date, start: `${12 + (i % 5)}:00`, items: [item(i % 2 ? 'oxtail' : 'test-pack')] }), NOW));
  for (const r of await Promise.allSettled(tries)) if (r.status === 'rejected') assert.equal(r.reason.code, 'stock', r.reason.stack);
  const used = (await repo.cookSheet(date)).dishes.find((d) => d.name === P.oxtail.name).portions;
  assert.equal(used, 3); assert.equal(await left('oxtail', date), 0);
});

test('an unpaid pack holds its dishes until the hold ends, and paying keeps them', async () => {
  const date = '2027-01-13'; await schedule.setStock(date, P.oxtail.id, 2);
  await settings.set('etransfer_email', 'pay@example.com');
  const o = await orders.place(input({ date, payment: 'etransfer', items: [item('test-pack')] }), NOW);
  assert.equal(await left('oxtail', date), 0);
  await orders.markPaid(o.id, { provider: 'etransfer', reference: o.number, amountCents: o.total_cents }, NOW);
  assert.equal(await left('oxtail', date), 0);
  await orders.reschedule(o.id, '2027-01-14', '13:00', {}, NOW);
  assert.equal(await left('oxtail', date), 2);
});

test('extras: the owner\'s picks first, never what is in the cart, one tap only when there is nothing to choose', async () => {
  const day = (await avail.build({ now: NOW, from: FRI, to: FRI })).days[0];
  const menu = Object.values(P).filter((p) => p.is_visible && p.sizes.length);
  const line = { productId: P.oxtail.id, product: P.oxtail };
  assert.equal(cart.extras({ lines: [] }, menu, day).length, 0);
  const marked = menu.map((p) => ({ ...p, is_extra: ['oxtail', 'jerk-pork'].includes(p.slug) ? 1 : 0 }));
  assert.deepEqual(cart.extras({ lines: [line] }, marked, day).map((p) => p.slug), ['jerk-pork']);
  assert.equal(cart.oneTap({ sizes: [1], has_spice: 0, groups: [{ min_select: 0 }] }), true);
  assert.equal(cart.oneTap({ sizes: [1], has_spice: 0, groups: [{ min_select: 1 }] }), false);
  assert.equal(cart.oneTap({ sizes: [1, 2], has_spice: 0, groups: [] }), false);
});

test('a weekly order is placed once per week, can be skipped, and says why when it cannot', async () => {
  const first = await orders.place(input({ start: '15:00', items: [item('jerk-chicken')] }), NOW);
  await assert.rejects(weekly.start(first, 'card'), code('payment'));
  const w = await weekly.start(first, 'pickup');
  assert.equal((await weekly.start(first, 'pickup')).id, w.id, 'pressing twice makes one');
  const at = (d) => new Date(`${d}T15:00:00Z`);
  await weekly.run(at('2027-01-11'));
  assert.equal((await weekly.runs(w.id)).length, 0, 'too early');
  await Promise.all([weekly.run(at('2027-01-12')), weekly.run(at('2027-01-12'))]); await weekly.run(at('2027-01-13'));
  const made = await repo.list('weekly_key IS NOT NULL', []);
  assert.equal(made.length, 1); assert.deepEqual([made[0].slot_date, made[0].slot_start, made[0].items[0].name], ['2027-01-15', '15:00', 'Jerk Chicken']);
  assert.equal(await weekly.next(w, at('2027-01-13')), '2027-01-22');
  await db.query("INSERT INTO weekly_runs (weekly_id,date,status) VALUES (?,'2027-01-22','skipped')", [w.id]);
  await weekly.run(at('2027-01-20')); assert.equal((await repo.list('weekly_key IS NOT NULL', [])).length, 1);
  await db.query('UPDATE products SET is_visible=0 WHERE id=?', [P['jerk-chicken'].id]);
  await weekly.run(at('2027-01-27')); await weekly.run(at('2027-01-27'));
  const [last] = await weekly.runs(w.id); assert.equal(last.status, 'failed'); assert.ok(last.note);
  await db.query('UPDATE products SET is_visible=1 WHERE id=?', [P['jerk-chicken'].id]);
  await weekly.setStatus(w.id, 'paused'); await weekly.run(at('2027-02-02')); assert.equal((await weekly.runs(w.id)).length, 3);
  await weekly.setStatus(w.id, 'active', new Date('2027-02-05T01:00:00Z'));
  assert.equal(await weekly.next(w, new Date('2027-02-05T01:00:00Z')), '2027-02-12', 'starting again too late begins the week after');
  await weekly.setStatus(w.id, 'stopped'); await weekly.setStatus(w.id, 'active'); assert.equal((await weekly.byId(w.id)).status, 'stopped');
});

test('a weekly add-on that was taken off the menu stops the order instead of changing it', async () => {
  const gravy = P.oxtail.groups.find((g) => g.id === addons).options[0];
  const o = await orders.place(input({ start: '16:00', items: [item('oxtail', { options: [gravy.id] })] }), NOW);
  const w = await weekly.start(o, 'pickup');
  await catalog.saveGroup(addons, { name: 'Test add-ons', min: 0, max: 2 }, [{ name: 'Extra rice', add_cents: 400 }], [P.oxtail.id]);
  await weekly.run(new Date('2027-01-12T15:00:00Z'));
  const [r] = await weekly.runs(w.id); assert.equal(r.status, 'failed'); assert.match(r.note, /Oxtail/i);
  await load();
});

const delivery = async (start) => {
  const o = await orders.place(input({ start, payment: 'etransfer', method: 'delivery', items: [item('jerk-chicken', { qty: 3 })], address: { line1: '1 Test St', unit: '4', city: 'Toronto', postal: 'M8Z 2R7', dropOff: 'door' } }), NOW);
  const r = await orders.markPaid(o.id, { provider: 'etransfer', reference: o.number, amountCents: o.total_cents }, NOW); assert.equal((await repo.byId(o.id)).status, 'confirmed', String(r)); return o.id;
};
test('Uber Direct: price, one booking, progress, and cancelling', async () => {
  uber.reply = {}; const id = await delivery('12:00');
  assert.equal((await couriers.quote(await repo.byId(id), NOW)).fee, 950); assert.equal((await repo.byId(id)).courier, '');
  const r = await Promise.allSettled([couriers.book(id, { now: NOW }), couriers.book(id, { now: NOW })]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1); assert.equal(count('POST /deliveries'), 1);
  let o = await repo.byId(id); assert.deepEqual([o.courier, o.courier_ref, o.courier_cents, o.courier_url], ['uber', 'del_1', 950, 'https://www.ubereats.com/t/1']);
  const { body } = uber.calls.find((c) => c.path === 'POST /deliveries');
  assert.deepEqual([body.quote_id, body.dropoff_phone_number, body.pickup_ready_dt, body.deliverable_action], ['q1', '+14165550100', '2027-01-08T17:00:00.000Z', 'deliverable_action_leave_at_door']);
  assert.match(body.dropoff_address, /^1 Test St, .*M8Z ?2R7/); assert.ok(!JSON.stringify(body).includes('test@example.com'), 'no email is sent to Uber');
  await assert.rejects(couriers.book(id, { now: NOW }), /already set/);
  await orders.advance(id, 'confirmed', null);
  uber.reply.get = { status: 'pickup_complete' }; await jobs['expire-holds'](NOW); assert.equal((await repo.byId(id)).status, 'out_for_delivery');
  uber.reply.get = { status: 'delivered' }; await jobs['expire-holds'](NOW); assert.equal((await repo.byId(id)).status, 'completed');

  const two = await delivery('13:00'); uber.reply = {}; await couriers.book(two, { now: NOW }); await orders.cancel(two, 'test');
  o = await repo.byId(two); assert.deepEqual([o.status, o.courier, o.courier_ref], ['cancelled', '', '']); assert.equal(count('POST /deliveries/del_1/cancel'), 1);
});

test('Uber Direct: the limit, refusals, silence, a cancelled courier and a failed cancel', async () => {
  const id = await delivery('14:00'); const get = () => repo.byId(id); const before = count('POST /deliveries');
  uber.reply = { quote: { id: 'q', fee: 1600, currency: 'cad' } }; await assert.rejects(couriers.book(id, { now: NOW }), /more than your limit/);
  uber.reply = { quote: { id: 'q', fee: 500, currency: 'usd' } }; await assert.rejects(couriers.book(id, { now: NOW }), /not Canadian/);
  uber.reply = { quote: { status: 400, message: 'too far' } }; await assert.rejects(couriers.book(id, { now: NOW }), /too far/);
  assert.equal(count('POST /deliveries'), before); assert.equal((await get()).courier_status, 'failed');
  uber.reply = { create: 'down' }; await assert.rejects(couriers.book(id, { now: NOW }), /did not answer/);
  const silent = uber.calls.at(-1).body.idempotency_key; uber.reply = {}; await couriers.book(id, { now: NOW });
  assert.equal(uber.calls.at(-1).body.idempotency_key, silent, 'after silence the same booking is repeated, not a second one');
  await orders.advance(id, 'confirmed', null);
  uber.reply = { get: { status: 'canceled' } }; await jobs['expire-holds'](NOW); assert.deepEqual([(await get()).courier, (await get()).courier_status, (await get()).status], ['', 'canceled', 'cooking']);
  uber.reply = {}; await couriers.book(id, { now: NOW }); assert.notEqual(uber.calls.at(-1).body.idempotency_key, silent);
  uber.reply = { cancel: { status: 400, message: 'too late' } }; await orders.cancel(id, 'test');
  const o = await get(); assert.deepEqual([o.status, o.courier_ref, o.courier_status], ['cancelled', 'del_1', 'cancel_failed']);
});
