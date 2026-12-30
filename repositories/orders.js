'use strict';
const { query, one, marks } = require('./db');

const insert = async (table, row, conn) => {
  const keys = Object.keys(row);
  return (await query(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${marks(keys)})`, Object.values(row), conn)).insertId;
};
async function withItems(orders, conn) {
  if (!orders.length) return orders;
  const ids = orders.map((o) => o.id);
  const items = await query(`SELECT * FROM order_items WHERE order_id IN (${marks(ids)}) ORDER BY id`, ids, conn);
  const opts = items.length ? await query(`SELECT * FROM order_item_options WHERE order_item_id IN (${marks(items)}) ORDER BY id`, items.map((i) => i.id), conn) : [];
  const parts = items.length ? await query(`SELECT * FROM order_item_parts WHERE order_item_id IN (${marks(items)}) ORDER BY id`, items.map((i) => i.id), conn) : [];
  for (const i of items) { i.options = opts.filter((o) => o.order_item_id === i.id); i.parts = parts.filter((p) => p.order_item_id === i.id); }
  for (const o of orders) o.items = items.filter((i) => i.order_id === o.id);
  return orders;
}
const get = async (where, params, conn, lock = '') => (await withItems(await query(`SELECT * FROM orders WHERE ${where} LIMIT 1 ${lock}`, params, conn), conn))[0] || null;
const byId = (id, conn) => get('id=?', [id], conn);
const lockById = (id, conn) => get('id=?', [id], conn, 'FOR UPDATE');
const byToken = (token) => get('token=?', [token]);
const byPaymentRef = (ref) => get('payment_ref=?', [ref]);

const LIVE = "('confirmed','cooking','ready','out_for_delivery')";
const list = async (where, params, tail = 'ORDER BY slot_start_utc, id') => withItems(await query(`SELECT * FROM orders WHERE ${where} ${tail}`, params));
const update = (id, changes, conn) => query(`UPDATE orders SET ${Object.keys(changes).map((k) => `${k}=?`).join(',')} WHERE id=?`, [...Object.values(changes), id], conn);
const addHistory = (orderId, status, note = '', userId = null, conn) => insert('order_status_history', { order_id: orderId, status, note, user_id: userId }, conn);
const history = (orderId) => query('SELECT h.*, u.name AS user_name FROM order_status_history h LEFT JOIN users u ON u.id=h.user_id WHERE order_id=? ORDER BY h.id', [orderId]);
const refunds = (orderId, conn) => query('SELECT * FROM refunds WHERE order_id=? ORDER BY id', [orderId], conn);
const dropHolds = (orderId, conn) => query('DELETE FROM stock_holds WHERE order_id=?', [orderId], conn);
const codeUses = async (code, now, conn) => (await one(`SELECT COUNT(*) AS n FROM orders WHERE discount_code=? AND (status IN ('confirmed','cooking','ready','out_for_delivery','completed') OR (status='pending_payment' AND hold_expires_at > ?))`, [code, now], conn)).n;
const discount = async (code, now, conn, lock = '') => {
  const row = code ? await one(`SELECT * FROM discount_codes WHERE code=? ${lock}`, [String(code).trim().toUpperCase()], conn) : null;
  if (row) row.uses = await codeUses(row.code, now, conn);
  return row;
};

/** Everything to cook on a date, grouped by dish, size, spice and options. */
async function cookSheet(date) {
  const orders = await list(`slot_date=? AND status IN ('confirmed','cooking','ready','out_for_delivery','completed')`, [date]);
  const dishes = new Map();
  const dish = (name, productId) => { if (!dishes.has(name)) dishes.set(name, { name, productId, plates: 0, portions: 0, pack: false, rows: new Map(), notes: [] }); return dishes.get(name); };
  for (const o of orders) for (const i of o.items) {
    const d = dish(i.name, i.product_id);
    if (i.parts.length) d.pack = true;
    for (const p of i.parts) { const x = dish(p.name, p.product_id); x.plates += p.portions; x.portions += p.portions; const l = `for ${i.name}`; x.rows.set(l, (x.rows.get(l) || 0) + p.portions); }
    const label = [i.size_name, i.spice && i.spice[0].toUpperCase() + i.spice.slice(1), ...i.options.map((x) => x.name)].filter(Boolean).join(', ') || 'Regular';
    d.plates += i.qty; d.portions += i.portions;
    d.rows.set(label, (d.rows.get(label) || 0) + i.qty);
    if (i.notes) d.notes.push({ number: o.number, qty: i.qty, text: i.notes, start: o.slot_start });
  }
  const windows = new Map();
  for (const o of orders) {
    const w = windows.get(o.slot_start) || { start: o.slot_start, end: o.slot_end, pickup: 0, delivery: 0 };
    w[o.fulfilment] += 1; windows.set(o.slot_start, w);
  }
  return { date, orders: orders.length, plates: orders.reduce((n, o) => n + o.items.reduce((m, i) => m + (i.parts.length ? i.parts.reduce((k, p) => k + p.portions, 0) : i.qty), 0), 0), dishes: [...dishes.values()].map((d) => ({ ...d, rows: [...d.rows].map(([label, qty]) => ({ label, qty })) })).sort((a, b) => b.plates - a.plates), windows: [...windows.values()].sort((a, b) => a.start.localeCompare(b.start)) };
}

module.exports = { LIVE, insert, byId, lockById, byToken, byPaymentRef, list, update, addHistory, history, refunds, dropHolds, discount, cookSheet, get };
