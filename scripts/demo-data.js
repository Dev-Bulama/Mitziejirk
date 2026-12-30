'use strict';
// DEVELOPMENT ONLY. Fills a local database with made-up orders, so every screen can be checked. Refuses to run in production.
const config = require('../config');
if (config.production) { console.error('Demo data is for development only.'); process.exit(1); }
const bcrypt = require('bcryptjs');
const { pool, query } = require('../repositories/db');
const settings = require('../repositories/settings');
const schedule = require('../repositories/schedule');
const catalog = require('../repositories/catalog');
const orders = require('../services/orders');
const catering = require('../services/catering');
const sched = require('../services/scheduling');

(async () => {
  for (const t of ['weekly_orders', 'stock_holds', 'refunds', 'payments', 'order_status_history', 'orders', 'catering_requests', 'daily_stock', 'time_windows', 'date_overrides', 'login_links', 'customers', 'recipe_items', 'ingredients', 'discount_codes']) await query(`DELETE FROM ${t}`);
  await settings.set('etransfer_email', 'demo@example.com'); await settings.set('pay_pickup', true);
  const hash = await bcrypt.hash('demo password only', 12);
  for (const [n, e, r] of [['Demo Owner', 'owner@example.com', 'owner'], ['Demo Kitchen', 'kitchen@example.com', 'kitchen'], ['Demo Driver', 'driver@example.com', 'driver']]) await query('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash), is_active=1', [n, e, hash, r]);
  const [{ id: owner }] = await query("SELECT id FROM users WHERE email='owner@example.com'");
  const [{ id: driver }] = await query("SELECT id FROM users WHERE email='driver@example.com'");
  // Made-up add-ons, side, drink and family pack, so those screens can be checked. Names start with Demo.
  await query("DELETE FROM option_groups WHERE name='Demo add-ons'"); await query("DELETE FROM products WHERE slug LIKE 'demo-%'");
  const before = await catalog.products(); const id = (slug) => before.find((p) => p.slug === slug).id; const cats = await catalog.categories();
  const add = (slug, name, cents, cat, extra, parts) => catalog.save(0, { category_id: cats.find((c) => c.slug === cat).id, slug, name, description: 'Made up for checking the design.', price_cents: cents, compare_at_cents: null, is_visible: 1, is_featured: 0, is_popular: 0, has_spice: 0, image_key: '', image_alt: '', daily_limit: 10, days_cooked: before.find((p) => p.slug === 'jerk-chicken').days_cooked, allergens: '', is_extra: extra }, [{ name: 'Regular', add_cents: 0, portions: 1 }], [], parts);
  await add('demo-side', 'Demo side', 500, 'sides-drinks', 1); await add('demo-drink', 'Demo drink', 300, 'sides-drinks', 1);
  await add('demo-family-pack', 'Demo family pack', 9900, 'boxes', 0, [{ productId: id('jerk-chicken'), portions: 4 }, { productId: id('curry-goat'), portions: 2 }]);
  await catalog.saveGroup(0, { name: 'Demo add-ons', min: 0, max: 2 }, [{ name: 'Demo extra gravy', add_cents: 150 }, { name: 'Demo extra rice', add_cents: 400 }, { name: 'Demo pepper sauce', add_cents: 0 }], ['jerk-chicken', 'oxtail', 'jerk-pork'].map(id));
  const products = (await catalog.products()).filter((p) => p.is_visible);
  const P = (slug) => products.find((p) => p.slug === slug);
  const item = (slug, qty, notes = '', spicy = true) => { const p = P(slug); return { productId: p.id, sizeId: p.sizes[0].id, spice: p.has_spice ? (spicy ? 'spicy' : 'mild') : '', options: [], qty, notes }; };
  const hours = await schedule.hours();
  const open = []; const all = Array.from({ length: 15 }, (_, i) => sched.addDays(sched.today(new Date()), i));
  for (const d of all) if (hours.find((h) => h.weekday === sched.weekday(d)).is_open) open.push(d);
  const names = ['Test Ann', 'Test Ben', 'Test Cara', 'Test Dev', 'Test Ela', 'Test Finn', 'Test Gia', 'Test Hal'];
  let n = 0;
  const place = async (date, start, items, { method = 'pickup', payment = 'etransfer', paid = true, address } = {}) => {
    const now = new Date(sched.toUtc(date, start).getTime() - 30 * 3600000);
    const who = names[n % names.length]; n += 1;
    const o = await orders.place({ source: 'phone', userId: owner, date, start, method, items, name: who, phone: '416 555 01' + String(10 + (n % 80)), email: `demo${n % 8}@example.com`, payment, tip: '0', address: address || { line1: `${n} Example Street`, postal: 'M8Z 2R7', city: 'Etobicoke', notes: n % 2 ? 'Side door' : '' } }, now);
    if (paid && payment === 'etransfer') await orders.markPaid(o.id, { provider: 'etransfer', reference: o.number, amountCents: o.total_cents, userId: owner }, now);
    return o;
  };
  const step = async (o, times) => { for (let i = 0; i < times; i += 1) { const [r] = await query('SELECT status FROM orders WHERE id=?', [o.id]); await orders.advance(o.id, r.status, owner); } };
  const windowsOf = (d) => { const h = hours.find((x) => x.weekday === sched.weekday(d)); return sched.windowsFor(sched.dayRules(d, { hours }), 60).map((w) => ({ ...w, delivery: h.delivery })); };

  const [d0, d1, d2, d3, d4] = open;
  const w0 = windowsOf(d0); const w1 = windowsOf(d1);
  await step(await place(d0, w0[0].start, [item('jerk-chicken', 2), item('oxtail', 1)]), 3);
  await step(await place(d0, w0[1].start, [item('curry-goat', 2)], { payment: 'pickup' }), 2);
  await step(await place(d0, w0[1].start, [item('jerk-pork', 1, 'Extra gravy please'), item('chicken-soup', 2)]), 1);
  await place(d0, w0[2].start, [item('jerk-chicken-roti', 3)]);
  if (w0[0].delivery) for (const i of [2, 3]) { const o = await place(d0, w0[i].start, [item('jerk-chicken', 3, '', i % 2)], { method: 'delivery' }); await query('UPDATE orders SET driver_id=? WHERE id=?', [driver, o.id]); if (i === 2) { await query("UPDATE orders SET driver_id=NULL, courier='uber', courier_url='https://example.com/demo-tracking', courier_cents=899 WHERE id=?", [o.id]); await step(o, 2); } }
  for (const w of w1.slice(0, 4)) for (const s of [['jerk-chicken', 2], ['oxtail', 2, 'No gravy on the rice'], ['curry-goat', 1]]) await place(d1, w.start, [item(...s), item('jerk-pork', 1, '', false)]);
  await schedule.setStock(d1, P('oxtail').id, 10); await schedule.setSoldOut(d1, P('chicken-soup').id, 1);
  await schedule.saveOverride({ date: d2, is_closed: 1, opens: null, closes: null, pickup: null, delivery: null, note: 'Demo closed day' });
  for (const w of windowsOf(d3)) { await schedule.setWindowLimit(d3, w.start, 1); await place(d3, w.start, [item('fried-chicken', 1)]); }
  const wf = windowsOf(d4); for (const w of wf.slice(0, Math.ceil(wf.length * 0.8))) { await schedule.setWindowLimit(d4, w.start, 1); await place(d4, w.start, [item('bbq-chicken', 1)]); }
  const weekly = require('../services/weekly'); const wk = await place(d1, w1[1].start, [item('demo-family-pack', 1), item('jerk-chicken', 2)], { payment: 'pickup' });
  await weekly.start(await require('../repositories/orders').byId(wk.id), 'pickup'); await weekly.run();
  const wait = await orders.place({ source: 'phone', userId: owner, date: open[5], start: windowsOf(open[5])[0].start, method: 'pickup', items: [item('oxtail', 1)], name: 'Test Waiting', phone: '416 555 0199', email: '', payment: 'etransfer', tip: '0' });
  const back = await place(d0, w0[3].start, [item('oxtail', 1)]); await orders.cancel(back.id, 'Customer called', { userId: owner });
  await catering.create({ name: 'Test Host', email: 'host@example.com', phone: '416 555 0100', event_type: 'Birthday', event_date: open[6], event_time: '16:00', guests: 40, dishes: 'Jerk Chicken, Curry Goat', budget: '', fulfilment: 'pickup', postal_code: '', notes: 'Two guests like it very mild.' });
  for (const [name, unit, have, low, per] of [['Oxtail', 'lb', 6, 5, { oxtail: 0.75 }], ['Chicken legs', 'lb', 10, 8, { 'jerk-chicken': 0.8, 'fried-chicken': 0.8, 'bbq-chicken': 0.8 }], ['Rice', 'lb', 30, 5, { 'jerk-chicken': 0.25, oxtail: 0.25, 'curry-goat': 0.25 }]]) { const r = await query('INSERT INTO ingredients (name,unit,on_hand,low_at) VALUES (?,?,?,?)', [name, unit, have, low]); for (const [slug, x] of Object.entries(per)) await query('INSERT INTO recipe_items VALUES (?,?,?)', [P(slug).id, r.insertId, x]); }
  await query("INSERT INTO discount_codes (code,type,value,min_subtotal_cents) VALUES ('DEMO10','percent',10,3000)");
  console.log(`Demo data ready. Waiting transfer: ${wait.number}. Sign in as owner@example.com, kitchen@example.com or driver@example.com with "demo password only".`);
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
