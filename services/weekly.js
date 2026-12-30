'use strict';
/**
 * Weekly orders. Each week becomes a normal order, a few days ahead, under the normal stock and price rules.
 * Cards are not charged automatically: customers pay by e-Transfer or at pickup.
 */
const crypto = require('crypto');
const { query, one } = require('../repositories/db');
const settingsRepo = require('../repositories/settings');
const orderRepo = require('../repositories/orders');
const catalog = require('../repositories/catalog');
const config = require('../config');
const orders = require('./orders');
const payments = require('./payments');
const notify = require('./notify');
const sched = require('./scheduling');

const PAY_HOURS = 24; // time to send an e-Transfer for a weekly order
const methods = (s, fulfilment) => (s.weekly_enabled ? payments.methods(s, fulfilment).filter((m) => m !== 'card') : []);
const byToken = async (token) => (/^[a-f0-9]{40}$/.test(String(token)) ? read(await one('SELECT * FROM weekly_orders WHERE token=?', [token])) : null);
const byId = async (id) => read(await one('SELECT * FROM weekly_orders WHERE id=?', [id]));
const bySource = async (orderId) => read(await one('SELECT * FROM weekly_orders WHERE source_order_id=?', [orderId]));
const read = (w) => (w ? { ...w, items: JSON.parse(w.items) } : null);
const list = async (where = "status<>'stopped'", params = []) => (await query(`SELECT * FROM weekly_orders WHERE ${where} ORDER BY status, weekday, start, id`, params)).map(read);
const runs = (id) => query('SELECT r.*, o.token AS order_token, o.number, o.status AS order_status FROM weekly_runs r LEFT JOIN orders o ON o.id=r.order_id WHERE weekly_id=? ORDER BY date DESC LIMIT 12', [id]);
const record = (id, date, status, orderId = null, note = '') => query('INSERT INTO weekly_runs (weekly_id,date,status,order_id,note) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE weekly_id=weekly_id', [id, date, status, orderId, String(note).slice(0, 300)]);

/** Turn an order the customer already placed into a weekly one, starting the week after. */
async function start(order, payment) {
  const s = await settingsRepo.all();
  if (!methods(s, order.fulfilment).includes(payment)) throw new orders.OrderError('payment', 'Choose how to pay for your weekly order.');
  if (!order.email || !order.items.every((i) => i.product_id)) throw new orders.OrderError('items', 'This order cannot be repeated. Please place a new one first.');
  const items = order.items.map((i) => ({ productId: i.product_id, sizeId: i.size_id, name: i.name, detail: [i.size_name, i.spice && (i.spice === 'mild' ? 'Mild' : 'Spicy'), ...i.options.map((o) => o.name)].filter(Boolean).join(', '), spice: i.spice, options: i.options.map((o) => o.option_id), qty: i.qty, notes: i.notes }));
  const token = crypto.randomBytes(20).toString('hex');
  const r = await query(`INSERT IGNORE INTO weekly_orders (token,source_order_id,customer_id,weekday,start,first_date,method,payment,name,email,phone,line1,unit,buzzer,city,postal,drop_off,notes,items) VALUES (${Array(19).fill('?').join(',')})`,
    [token, order.id, order.customer_id, sched.weekday(order.slot_date), order.slot_start, sched.addDays(order.slot_date, 7), order.fulfilment, payment, order.name, order.email, order.phone, order.address_line1, order.address_unit, order.address_buzzer, order.address_city, order.address_postal, order.drop_off, order.driver_notes, JSON.stringify(items)]);
  const w = await bySource(order.id);
  if (r.affectedRows) await notify.email(`weekly-start:${w.id}`, w.email, `Your weekly order, every ${sched.name.weekday(order.slot_date)}`, 'plain', { heading: 'Your weekly order is set', paragraphs: [`Every ${sched.name.weekday(order.slot_date)} at ${sched.timeLabel(w.start)}: ${items.map((i) => `${i.qty} x ${i.name}`).join(', ')}.`, `We place each order about ${ahead(s)} days before and email you ${payment === 'etransfer' ? 'how to pay' : 'to confirm it'}. Prices are the menu prices that week.`, 'You can skip a week, pause or stop at any time.'], button: ['Change or stop it', link(w)] });
  return w;
}
const link = (w) => `${config.siteUrl}/weekly/${w.token}`;
/** Days ahead to place each order. Never so late that the kitchen's notice rule would refuse it. */
const ahead = (s) => Math.min(s.horizon_days, Math.max(s.weekly_days_ahead, Math.ceil(s.lead_hours / 24) + 1));

/** The next date that has not been ordered or skipped yet. */
async function next(w, now = new Date()) {
  const done = new Set((await query('SELECT date FROM weekly_runs WHERE weekly_id=?', [w.id])).map((r) => r.date));
  let d = sched.addDays(sched.today(now), 1); if (d < w.first_date) d = w.first_date;
  for (let i = 0; i < 400; i += 1, d = sched.addDays(d, 1)) if (sched.weekday(d) === w.weekday && !done.has(d)) return d;
  return null;
}
async function skip(w, date) { if (date && date === await next(w)) { await record(w.id, date, 'skipped'); return true; } return false; }
async function setStatus(id, status, now = new Date()) {
  await query("UPDATE weekly_orders SET status=? WHERE id=? AND status<>'stopped'", [status, id]);
  if (status !== 'active') return;
  // Starting again too close to the day: begin with the week after instead of failing.
  const w = await byId(id); const s = await settingsRepo.all(); const d = await next(w, now);
  if (w.status === 'active' && d && !sched.hasLeadTime(sched.toUtc(d, w.start), now, s.lead_hours)) await record(id, d, 'skipped');
}

async function placeOne(w, date, s, products, now) {
  const missing = w.items.filter((i) => { const p = products.find((x) => x.id === i.productId); const have = p ? p.groups.flatMap((g) => g.options.map((o) => o.id)) : []; return !p || !p.sizes.some((z) => z.id === i.sizeId) || i.options.some((o) => !have.includes(o)); });
  if (missing.length) throw new orders.OrderError('items', `${missing.map((i) => i.name).join(', ')} has changed on the menu.`);
  return orders.place({
    date, start: w.start, method: w.method, items: w.items, payment: w.payment, tip: '0', name: w.name, email: w.email, phone: w.phone, weeklyKey: `${w.id}:${date}`, holdMinutes: PAY_HOURS * 60,
    address: { line1: w.line1, unit: w.unit, buzzer: w.buzzer, city: w.city, postal: w.postal, notes: w.notes, dropOff: w.drop_off }
  }, now);
}
/** Place every weekly order that is due. Safe to run as often as you like. */
async function run(now = new Date()) {
  const s = await settingsRepo.all();
  if (!s.weekly_enabled || s.paused) return 'Weekly orders are off';
  const today = sched.today(now); const last = sched.addDays(today, ahead(s)); let placed = 0; let failed = 0;
  const products = await catalog.products();
  for (const w of await list("status='active'")) {
    const date = await next(w, now);
    if (!date || date > last) continue;
    try {
      const o = await placeOne(w, date, s, products, now);
      await record(w.id, date, 'placed', o.id); placed += 1;
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') { const o = await orderRepo.get('weekly_key=?', [`${w.id}:${date}`]); if (o) { await record(w.id, date, 'placed', o.id); continue; } }
      if (!(err instanceof orders.OrderError)) { console.error(`Weekly order ${w.id} will be tried again:`, err.message); continue; }
      await record(w.id, date, 'failed', null, err.message); failed += 1;
      const day = sched.name.short(date);
      await notify.email(`weekly-failed:${w.id}:${date}`, w.email, `We could not place your weekly order for ${day}`, 'plain', { heading: `No order for ${day}`, paragraphs: [`We could not place your weekly order for ${day}: ${err.message}`, 'You have not been charged. You can still order something else, and next week we will try again as usual.'], button: ['See the menu', `${config.siteUrl}/menu`] });
      await notify.owner(`weekly-failed-owner:${w.id}:${date}`, `Weekly order not placed: ${w.name}, ${day}`, 'plain', { heading: 'A weekly order was not placed', paragraphs: [`${w.name}, ${w.phone}. ${day}: ${err.message}`, 'We told the customer.'], button: ['Weekly orders', `${config.siteUrl}/admin/weekly`] });
    }
  }
  return `${placed} weekly orders placed, ${failed} could not be`;
}
module.exports = { methods, byToken, byId, bySource, list, runs, start, next, skip, setStatus, run, ahead };
