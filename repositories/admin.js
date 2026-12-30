'use strict';
const { query, one } = require('./db');

const userByEmail = (email) => one('SELECT * FROM users WHERE email=? AND is_active=1', [email]);
const userById = (id) => one('SELECT id,name,email,role FROM users WHERE id=? AND is_active=1', [id]);
const users = () => query('SELECT id,name,email,role,is_active,last_login_at FROM users ORDER BY is_active DESC, name');
const drivers = () => query("SELECT id,name FROM users WHERE is_active=1 AND role IN ('driver','owner') ORDER BY role, name");
const audit = (userId, action, detail = '') => query('INSERT INTO audit_log (user_id,action,detail) VALUES (?,?,?)', [userId, action, String(detail).slice(0, 500)]);
const auditLog = () => query('SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 60');

/** Things that need the owner's attention. */
const todo = async () => ({
  transfers: await query("SELECT id,number,name,total_cents,hold_expires_at FROM orders WHERE status='pending_payment' AND payment_method='etransfer' ORDER BY hold_expires_at"),
  refunds: await query("SELECT r.id,r.amount_cents,r.status,o.id AS order_id,o.number,o.name FROM refunds r JOIN orders o ON o.id=r.order_id WHERE r.status<>'done' ORDER BY r.id"),
  couriers: await query("SELECT id,number,name,courier_status,courier_note FROM orders WHERE slot_date >= CURDATE() - INTERVAL 1 DAY AND (courier_status='cancel_failed' OR (courier_status IN ('failed','canceled','returned') AND status IN ('confirmed','cooking','out_for_delivery'))) ORDER BY slot_start_utc"),
  catering: (await one("SELECT COUNT(*) AS n FROM catering_requests WHERE status='request'")).n
});
const latest = async (since) => one("SELECT COALESCE(MAX(id),0) AS latest, COALESCE(SUM(id>?),0) AS fresh FROM orders WHERE status IN ('confirmed','cooking','ready','out_for_delivery') OR (status='pending_payment' AND payment_method='etransfer')", [since]);

const SOLD = "o.status IN ('confirmed','cooking','ready','out_for_delivery','completed')";
const report = async (from, to) => ({
  days: await query(`SELECT slot_date AS date, COUNT(*) AS orders, SUM(fulfilment='pickup') AS pickup, SUM(fulfilment='delivery') AS delivery, SUM(subtotal_cents) AS food, SUM(discount_cents) AS discount, SUM(delivery_cents) AS fees, SUM(tax_cents) AS tax, SUM(tip_cents) AS tips, SUM(total_cents) AS total, SUM(refunded_cents) AS refunded, SUM(courier_cents) AS courier, SUM(courier<>'' AND courier_cents IS NULL) AS uncosted FROM orders o WHERE ${SOLD} AND slot_date BETWEEN ? AND ? GROUP BY slot_date ORDER BY slot_date`, [from, to]),
  dishes: await query(`SELECT i.name, SUM(i.qty) AS qty, SUM(i.unit_cents*i.qty) AS cents FROM order_items i JOIN orders o ON o.id=i.order_id WHERE ${SOLD} AND o.slot_date BETWEEN ? AND ? GROUP BY i.name ORDER BY qty DESC`, [from, to])
});

const ingredients = () => query('SELECT * FROM ingredients ORDER BY name');
const recipes = () => query('SELECT r.*, i.name, i.unit FROM recipe_items r JOIN ingredients i ON i.id=r.ingredient_id ORDER BY i.name');
const saveIngredient = (i) => query('INSERT INTO ingredients (name,unit,on_hand,low_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE unit=VALUES(unit), on_hand=VALUES(on_hand), low_at=VALUES(low_at)', [i.name, i.unit, i.onHand, i.lowAt]);
const removeIngredient = (id) => query('DELETE FROM ingredients WHERE id=?', [id]);
const setRecipe = (productId, ingredientId, per) => (per > 0
  ? query('INSERT INTO recipe_items (product_id,ingredient_id,per_portion) VALUES (?,?,?) ON DUPLICATE KEY UPDATE per_portion=VALUES(per_portion)', [productId, ingredientId, per])
  : query('DELETE FROM recipe_items WHERE product_id=? AND ingredient_id=?', [productId, ingredientId]));
const booked = (from, to) => query(`SELECT u.product_id, u.name, SUM(u.portions) AS portions FROM (
  SELECT i.product_id, i.name, i.portions FROM order_items i JOIN orders o ON o.id=i.order_id WHERE ${SOLD} AND o.slot_date BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM order_item_parts k WHERE k.order_item_id=i.id)
  UNION ALL SELECT k.product_id, k.name, k.portions FROM order_item_parts k JOIN order_items i ON i.id=k.order_item_id JOIN orders o ON o.id=i.order_id WHERE ${SOLD} AND o.slot_date BETWEEN ? AND ?
) u WHERE u.product_id IS NOT NULL GROUP BY u.product_id, u.name ORDER BY u.name`, [from, to, from, to]);

const discounts = () => query(`SELECT d.*, (SELECT COUNT(*) FROM orders o WHERE o.discount_code=d.code AND ${SOLD}) AS uses FROM discount_codes d ORDER BY is_active DESC, id DESC`);
const addDiscount = (d) => query('INSERT INTO discount_codes (code,type,value,min_subtotal_cents,ends_at,max_uses) VALUES (?,?,?,?,?,?)', [d.code, d.type, d.value, d.min, d.endsAt, d.maxUses]);
const toggleDiscount = (id) => query('UPDATE discount_codes SET is_active=1-is_active WHERE id=?', [id]);
const reviews = () => query('SELECT * FROM reviews ORDER BY id DESC');
const addReview = (r) => query('INSERT INTO reviews (author,body,source) VALUES (?,?,?)', [r.author, r.body, r.source]);
const toggleReview = (id) => query('UPDATE reviews SET is_approved=1-is_approved WHERE id=?', [id]);
const addUser = (u) => query('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)', [u.name, u.email, u.hash, u.role]);
const setUserActive = (id, on) => query('UPDATE users SET is_active=? WHERE id=?', [on, id]);
const setPassword = (id, hash) => query('UPDATE users SET password_hash=? WHERE id=?', [hash, id]);
const signedIn = (id) => query('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=?', [id]);

module.exports = { userByEmail, userById, users, drivers, audit, auditLog, todo, latest, report, ingredients, recipes, saveIngredient, removeIngredient, setRecipe, booked, discounts, addDiscount, toggleDiscount, reviews, addReview, toggleReview, addUser, setUserActive, setPassword, signedIn };
