'use strict';
const crypto = require('crypto');
const config = require('../config');
const { query, one, transaction } = require('../repositories/db');
const payments = require('./payments');
const notify = require('./notify');
const money = require('./money');
const sched = require('./scheduling');
const settingsRepo = require('../repositories/settings');

const byToken = (t) => one('SELECT * FROM catering_requests WHERE token=?', [t]);
const byId = (id) => one('SELECT * FROM catering_requests WHERE id=?', [id]);
const list = (open) => query(`SELECT * FROM catering_requests WHERE status ${open ? 'NOT ' : ''}IN ('done','declined') ORDER BY event_date`);
const link = (c) => `${config.siteUrl}/catering/${c.token}`;

async function create(v) {
  const token = crypto.randomBytes(20).toString('hex');
  const keys = Object.keys(v);
  const r = await query(`INSERT INTO catering_requests (token,${keys.join(',')}) VALUES (?,${keys.map(() => '?').join(',')})`, [token, ...Object.values(v)]);
  const c = await byId(r.insertId);
  const facts = [`${c.event_type} on ${sched.name.full(c.event_date)}${c.event_time ? ` at ${sched.timeLabel(c.event_time)}` : ''}`, `${c.guests} guests, ${c.fulfilment}${c.postal_code ? ` to ${c.postal_code}` : ''}`, `Dishes: ${c.dishes || 'not chosen'}`, `Budget: ${c.budget || 'not given'}`];
  await notify.email(`catering-received:${c.id}`, c.email, 'We have your catering request', 'plain', { heading: 'Thank you. We have your request.', paragraphs: ['We will reply with a price. You can check your request any time.', ...facts], button: ['See your request', link(c)] });
  await notify.owner(`catering-new:${c.id}`, `Catering request: ${c.guests} guests, ${sched.name.short(c.event_date)}`, 'plain', { heading: `${c.name} wants catering`, paragraphs: [...facts, c.notes && `Notes: ${c.notes}`, `Call ${c.phone} or email ${c.email}`].filter(Boolean), button: ['Open and send a quote', `${config.siteUrl}/admin/catering/${c.id}`] });
  return token;
}

async function quote(id, { quoteCents, depositCents, message }) {
  await query("UPDATE catering_requests SET status='quoted', quote_cents=?, deposit_cents=?, quote_message=? WHERE id=? AND status IN ('request','quoted')", [quoteCents, depositCents, message, id]);
  const c = await byId(id);
  if (c.status !== 'quoted') return;
  await notify.email(`catering-quote:${id}:${quoteCents}:${depositCents}:${Date.now()}`, c.email, `Your catering quote: ${money.format(quoteCents)}`, 'plain', { heading: 'Your catering quote', paragraphs: [`Total: ${money.format(quoteCents)}. Deposit to hold the date: ${money.format(depositCents)}.`, message].filter(Boolean), button: ['See the quote and pay the deposit', link(c)] });
}

/** Returns the address to send the customer to. */
async function startDeposit(c) {
  if (payments.isFake()) { await depositPaid(c.id, 'fake'); return `/catering/${c.token}`; }
  const stripe = require('stripe')(config.stripe.secretKey);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment', customer_email: c.email, success_url: `${link(c)}?paid=1`, cancel_url: link(c), metadata: { catering_id: String(c.id) },
    line_items: [{ quantity: 1, price_data: { currency: 'cad', unit_amount: c.deposit_cents, product_data: { name: `Catering deposit, ${sched.name.short(c.event_date)}` } } }]
  });
  return session.url;
}
async function depositPaid(id, ref) {
  const changed = await transaction(async (conn) => (await query("UPDATE catering_requests SET status='deposit_paid', deposit_ref=? WHERE id=? AND status='quoted'", [ref, id], conn)).affectedRows);
  if (!changed) return;
  const c = await byId(id);
  const s = await settingsRepo.all();
  await notify.email(`catering-deposit:${id}`, c.email, 'We have your deposit', 'plain', { heading: 'Your date is held', paragraphs: [`We received ${money.format(c.deposit_cents)} for ${sched.name.full(c.event_date)}. We will contact you to settle the details.`, `Questions? Call ${s.phone}.`], button: ['See your request', link(c)] });
  await notify.owner(`catering-deposit-owner:${id}`, `Deposit paid: ${c.name}, ${sched.name.short(c.event_date)}`, 'plain', { heading: 'A catering deposit has been paid', paragraphs: [`${c.name}: ${money.format(c.deposit_cents)} of ${money.format(c.quote_cents)}`], button: ['Open request', `${config.siteUrl}/admin/catering/${id}`] });
}
const setStatus = (id, status) => query('UPDATE catering_requests SET status=? WHERE id=?', [status, id]);

module.exports = { byToken, byId, list, create, quote, startDeposit, depositPaid, setStatus };
