'use strict';
const crypto = require('crypto');
const { query, one } = require('./db');
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const byEmail = (email, conn) => one('SELECT * FROM customers WHERE email=?', [email], conn);
const byId = (id) => one('SELECT * FROM customers WHERE id=?', [id]);

/** Find or create by email. Consent is only ever added here, never removed or assumed. */
async function upsert({ name, email, phone = '', consent = false }, conn) {
  await query('INSERT INTO customers (name,email,phone,unsubscribe_token) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE phone=IF(phone=?,VALUES(phone),phone)', [name, email, phone, crypto.randomBytes(16).toString('hex'), ''], conn);
  if (consent) await query('UPDATE customers SET marketing_consent_at=COALESCE(marketing_consent_at, UTC_TIMESTAMP()) WHERE email=?', [email], conn);
  return byEmail(email, conn);
}
const unsubscribe = async (token) => (await query('UPDATE customers SET marketing_consent_at=NULL WHERE unsubscribe_token=?', [token])).affectedRows > 0;
const addresses = (id) => query('SELECT * FROM addresses WHERE customer_id=? ORDER BY id DESC', [id]);
const saveAddress = (id, a) => query('INSERT INTO addresses (customer_id,line1,unit,buzzer,city,postal_code,driver_notes) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE buzzer=VALUES(buzzer), driver_notes=VALUES(driver_notes)', [id, a.line1, a.unit, a.buzzer, a.city, a.postal, a.notes]);
const removeAddress = (customerId, id) => query('DELETE FROM addresses WHERE id=? AND customer_id=?', [id, customerId]);

async function createLoginLink(email, now) {
  const token = crypto.randomBytes(32).toString('hex');
  await query('INSERT INTO login_links (token_hash,email,expires_at) VALUES (?,?,?)', [hash(token), email, new Date(now.getTime() + 30 * 60000)]);
  return token;
}
/** Works once. Returns the email, or null. */
async function useLoginLink(token, now) {
  const r = await query('UPDATE login_links SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at > ?', [now, hash(String(token)), now]);
  return r.affectedRows ? (await one('SELECT email FROM login_links WHERE token_hash=?', [hash(String(token))])).email : null;
}
const search = (q) => query(`SELECT c.*, COUNT(o.id) AS orders, COALESCE(SUM(o.total_cents - o.refunded_cents),0) AS spent, MAX(o.slot_date) AS last_order
  FROM customers c LEFT JOIN orders o ON o.customer_id=c.id AND o.status IN ('confirmed','cooking','ready','out_for_delivery','completed')
  WHERE c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? GROUP BY c.id ORDER BY last_order DESC, c.id DESC LIMIT 200`, Array(3).fill(`%${q}%`));

module.exports = { byEmail, byId, upsert, unsubscribe, addresses, saveAddress, removeAddress, createLoginLink, useLoginLink, search };
