'use strict';
const { query, one } = require('./db');

/** Statuses that use up portions and a place in the window for good. */
const COMMITTED = "('confirmed','cooking','ready','out_for_delivery','completed')";

const hours = (conn) => query('SELECT * FROM business_hours ORDER BY weekday', [], conn);
const overrides = async (from, to, conn) => Object.fromEntries((await query('SELECT * FROM date_overrides WHERE date BETWEEN ? AND ?', [from, to], conn)).map((o) => [o.date, o]));
const windowLimits = (from, to, conn) => query('SELECT * FROM time_windows WHERE date BETWEEN ? AND ? AND max_orders IS NOT NULL', [from, to], conn);
const stockRows = (from, to, conn) => query('SELECT * FROM daily_stock WHERE date BETWEEN ? AND ?', [from, to], conn);

/** Portions taken per dish per date: real orders plus holds that have not run out. */
const dishUse = (from, to, now, { exclude = 0 } = {}, conn) => query(`
  SELECT date, product_id, SUM(portions) AS used FROM (
    SELECT o.slot_date AS date, k.product_id, k.portions FROM orders o JOIN order_items i ON i.order_id = o.id JOIN order_item_parts k ON k.order_item_id = i.id
      WHERE o.slot_date BETWEEN ? AND ? AND o.status IN ${COMMITTED} AND k.product_id IS NOT NULL AND o.id <> ?
    UNION ALL
    SELECT o.slot_date AS date, i.product_id, i.portions FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.slot_date BETWEEN ? AND ? AND o.status IN ${COMMITTED} AND i.product_id IS NOT NULL AND o.id <> ?
    UNION ALL
    SELECT h.date, h.product_id, h.portions FROM stock_holds h JOIN orders o ON o.id = h.order_id
      WHERE h.date BETWEEN ? AND ? AND h.expires_at > ? AND o.status = 'pending_payment' AND o.id <> ?
  ) u GROUP BY date, product_id`, [from, to, exclude, from, to, exclude, from, to, now, exclude], conn);

/** Dishes inside any of these packs. */
const packParts = async (ids, conn) => (ids.length ? (await query(`SELECT DISTINCT product_id FROM pack_items WHERE pack_id IN (${ids.map(() => '?').join(',')})`, ids, conn)).map((r) => r.product_id) : []);

const windowUse = (from, to, now, { exclude = 0 } = {}, conn) => query(`
  SELECT slot_date AS date, slot_start AS start, COUNT(*) AS used FROM orders
  WHERE slot_date BETWEEN ? AND ? AND id <> ? AND (status IN ${COMMITTED} OR (status = 'pending_payment' AND hold_expires_at > ?))
  GROUP BY slot_date, slot_start`, [from, to, exclude, now], conn);

/** Lock the window, then each dish in id order, so two customers can never both take the last one. */
async function lockSlot(conn, date, start, productIds) {
  // ON DUPLICATE KEY takes the exclusive lock straight away. INSERT IGNORE takes a shared one first, which deadlocks.
  await query('INSERT INTO time_windows (date,start) VALUES (?,?) ON DUPLICATE KEY UPDATE start=VALUES(start)', [date, start], conn);
  await query('SELECT start FROM time_windows WHERE date=? AND start=? FOR UPDATE', [date, start], conn);
  for (const id of [...new Set(productIds)].sort((a, b) => a - b)) {
    await query('INSERT INTO daily_stock (date,product_id) VALUES (?,?) ON DUPLICATE KEY UPDATE product_id=VALUES(product_id)', [date, id], conn);
    await query('SELECT product_id FROM daily_stock WHERE date=? AND product_id=? FOR UPDATE', [date, id], conn);
  }
}

const zones = (conn) => query('SELECT * FROM delivery_zones ORDER BY fee_cents, id', [], conn);

/* ----- admin ----- */
const saveHours = (h) => query('REPLACE INTO business_hours (weekday,is_open,opens,closes,pickup,delivery) VALUES (?,?,?,?,?,?)', [h.weekday, h.is_open, h.opens, h.closes, h.pickup, h.delivery]);
const saveOverride = (o) => query('REPLACE INTO date_overrides (date,is_closed,opens,closes,pickup,delivery,note) VALUES (?,?,?,?,?,?,?)', [o.date, o.is_closed, o.opens, o.closes, o.pickup, o.delivery, o.note || '']);
const removeOverride = (date) => query('DELETE FROM date_overrides WHERE date=?', [date]);
const setWindowLimit = (date, start, max) => query('INSERT INTO time_windows (date,start,max_orders) VALUES (?,?,?) ON DUPLICATE KEY UPDATE max_orders=VALUES(max_orders)', [date, start, max]);
const setStock = (date, productId, limit) => query('INSERT INTO daily_stock (date,product_id,limit_portions) VALUES (?,?,?) ON DUPLICATE KEY UPDATE limit_portions=VALUES(limit_portions)', [date, productId, limit]);
const setSoldOut = (date, productId, on) => query('INSERT INTO daily_stock (date,product_id,sold_out) VALUES (?,?,?) ON DUPLICATE KEY UPDATE sold_out=VALUES(sold_out)', [date, productId, on]);
const copyStock = (from, to) => query('INSERT INTO daily_stock (date,product_id,limit_portions) SELECT ?, s.product_id, s.limit_portions FROM daily_stock s WHERE s.date=? ON DUPLICATE KEY UPDATE limit_portions=VALUES(limit_portions)', [to, from]);
const saveZone = (id, z) => (id
  ? query('UPDATE delivery_zones SET name=?,prefixes=?,fee_cents=?,min_cents=?,is_active=?,is_placeholder=0 WHERE id=?', [z.name, z.prefixes, z.fee, z.min, z.active, id])
  : query('INSERT INTO delivery_zones (name,prefixes,fee_cents,min_cents,is_active) VALUES (?,?,?,?,?)', [z.name, z.prefixes, z.fee, z.min, z.active]));
const ordersOn = async (date) => (await one(`SELECT COUNT(*) AS n FROM orders WHERE slot_date=? AND status IN ${COMMITTED}`, [date])).n;

module.exports = { COMMITTED, hours, overrides, windowLimits, stockRows, dishUse, packParts, windowUse, lockSlot, zones, saveHours, saveOverride, removeOverride, setWindowLimit, setStock, setSoldOut, copyStock, saveZone, ordersOn };
