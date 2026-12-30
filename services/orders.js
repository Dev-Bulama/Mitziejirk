'use strict';
/** Placing, paying for, moving and cancelling orders. Stock is only ever decided here, inside a locked transaction. */
const crypto = require('crypto');
const { transaction, query } = require('../repositories/db');
const repo = require('../repositories/orders');
const schedule = require('../repositories/schedule');
const customers = require('../repositories/customers');
const availability = require('./availability');
const sched = require('./scheduling');
const cart = require('./cart');
const pricing = require('./pricing');
const postal = require('./postal');
const payments = require('./payments');
const notify = require('./notify');
const money = require('./money');
const couriers = require('./couriers');
const { portionsUsed, fromOrder } = require('./stock');

class OrderError extends Error {
  constructor(code, message, field) { super(message); this.code = code; this.field = field || code; }
}
const fail = (code, message, field) => { throw new OrderError(code, message, field); };

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const orderNumber = () => `MJ-${Array.from(crypto.randomBytes(5), (b) => ALPHABET[b % ALPHABET.length]).join('')}`;

/** Compare what is wanted against live stock. Call only after lockSlot. */
function checkStock(day, lines) {
  const wanted = portionsUsed(lines);
  const dayName = sched.name.weekday(day.date);
  for (const [id, { name, n }] of wanted) {
    const s = day.dishes[id];
    if (!s || s.state === 'not_cooked') fail('stock', `${name} is not cooked on ${dayName}.`, 'items');
    if (s.state === 'sold_out') fail('stock', `${name} has just sold out for ${dayName}.`, 'items');
    if (n > s.left) fail('stock', `Only ${s.left} ${name} left for ${dayName}. Please lower the quantity.`, 'items');
  }
}

/**
 * Create an order. `input.items` holds ids and choices; every price is read from the database.
 * Card and e-Transfer orders hold their portions until paid. Others are confirmed at once.
 */
async function place(input, now = new Date()) {
  const phone = input.source === 'phone';
  const id = await transaction(async (conn) => {
    if (!sched.isDate(input.date)) fail('date', 'Please choose a day.');
    if (!sched.isTime(input.start)) fail('window', 'Please choose a time window.');
    if (!input.items.length) fail('items', 'Your order is empty. Add a dish first.');
    const ids = input.items.map((i) => Number(i.productId));
    await schedule.lockSlot(conn, input.date, input.start, [...ids, ...await schedule.packParts(ids, conn)]);

    const a = await availability.build({ now, from: input.date, to: input.date, conn });
    const s = a.settings;
    if (s.paused && !phone) fail('paused', s.paused_message);
    const day = a.days[0];
    const today = sched.today(now);
    if (input.date < today || input.date > sched.addDays(today, s.horizon_days)) fail('date', `Please choose a day in the next ${s.horizon_days} days.`);
    const problem = sched.slotProblem({ day, start: input.start, method: input.method, now, leadHours: s.lead_hours });
    if (problem) fail(problem.code, problem.message);

    const lines = input.items.map((raw) => {
      const { line, error } = cart.buildLine(a.products.find((p) => p.id === Number(raw.productId)), raw);
      if (error) fail('items', error);
      return line;
    });
    checkStock(day, lines);
    const subtotal = lines.reduce((sum, l) => sum + l.unitCents * l.qty, 0);

    let zone = null;
    const address = input.address || {};
    if (input.method === 'delivery') {
      zone = postal.zoneFor(address.postal, await schedule.zones(conn));
      if (!zone) fail('postal', 'We do not deliver to that postal code yet. Choose pickup, or ask us for a catering quote.');
      if (subtotal < zone.min_cents) fail('minimum', `Delivery to ${zone.name} needs ${money.format(zone.min_cents)} of food. Add ${money.format(zone.min_cents - subtotal)} more, or choose pickup.`);
      if (!address.line1) fail('line1', 'Please enter your street address.');
    }
    const discount = input.code ? await repo.discount(input.code, now, conn, 'FOR UPDATE') : null;
    if (input.code) { const bad = pricing.discountProblem(discount, subtotal, now); if (bad) fail('code', bad); }

    const allowed = phone ? ['etransfer', 'pickup'] : payments.methods(s, input.method);
    if (!allowed.includes(input.payment)) fail('payment', 'Please choose how to pay.');
    const t = pricing.totals({
      lines, deliveryCents: zone ? zone.fee_cents : 0, discount, taxBasisPoints: s.hst_basis_points, taxIncluded: s.prices_include_tax,
      tipCents: cart.tipCents(input.tip, subtotal - pricing.discountAmount(discount, subtotal), s)
    });
    // The page's total is only compared, never used. A mismatch means a price changed while they were ordering.
    if (input.shownTotal !== undefined && input.shownTotal !== '' && Number(input.shownTotal) !== t.total) {
      fail('total', `The total has changed to ${money.format(t.total)}. Please check your order, then pay.`);
    }

    const customer = input.email ? await customers.upsert({ name: input.name, email: input.email, phone: input.phone, consent: input.consent }, conn) : null;
    if (customer && input.saveAddress && zone) await query('INSERT INTO addresses (customer_id,line1,unit,buzzer,city,postal_code,driver_notes) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE buzzer=VALUES(buzzer), driver_notes=VALUES(driver_notes)', [customer.id, address.line1, address.unit || '', address.buzzer || '', address.city || s.city, postal.normalise(address.postal), address.notes || ''], conn);

    const waits = input.payment !== 'pickup';
    const expires = waits ? new Date(now.getTime() + (input.holdMinutes || (input.payment === 'etransfer' ? s.etransfer_hold_minutes : s.hold_minutes)) * 60000) : null;
    const w = day.windows.find((x) => x.start === input.start);
    const orderId = await repo.insert('orders', {
      number: orderNumber(), token: crypto.randomBytes(20).toString('hex'), customer_id: customer ? customer.id : null,
      name: input.name, email: input.email || '', phone: input.phone, source: phone ? 'phone' : 'web',
      status: waits ? 'pending_payment' : 'confirmed', payment_method: input.payment, payment_status: input.payment === 'etransfer' ? 'awaiting_transfer' : 'unpaid',
      fulfilment: input.method, slot_date: input.date, slot_start: w.start, slot_end: w.end, slot_start_utc: w.startUtc, slot_end_utc: w.endUtc,
      address_line1: zone ? address.line1 : '', address_unit: zone ? address.unit || '' : '', address_buzzer: zone ? address.buzzer || '' : '', address_city: zone ? address.city || s.city : '',
      address_postal: zone ? postal.normalise(address.postal) : '', drop_off: zone ? address.dropOff || 'hand' : '', driver_notes: zone ? address.notes || '' : '', zone_name: zone ? zone.name : '',
      subtotal_cents: t.subtotal, delivery_cents: t.delivery, discount_cents: t.discount, tax_cents: t.tax, tip_cents: t.tip, total_cents: t.total,
      tax_basis_points: t.taxBasisPoints, tax_included: t.taxIncluded, discount_code: discount ? discount.code : '', hold_expires_at: expires, weekly_key: input.weeklyKey || null, created_at: now
    }, conn);
    for (const l of lines) {
      const itemId = await repo.insert('order_items', { order_id: orderId, product_id: l.productId, size_id: l.sizeId, name: l.name, size_name: l.sizeName, spice: l.spice, notes: l.notes, unit_cents: l.unitCents, qty: l.qty, portions: l.portions }, conn);
      for (const o of l.options) await repo.insert('order_item_options', { order_item_id: itemId, option_id: o.id, group_name: o.group, name: o.name, add_cents: o.addCents }, conn);
      for (const p of l.parts) await repo.insert('order_item_parts', { order_item_id: itemId, product_id: p.productId, name: p.name, portions: p.portions }, conn);
      if (waits) for (const x of [l, ...l.parts]) await repo.insert('stock_holds', { order_id: orderId, product_id: x.productId, date: input.date, portions: x.portions, expires_at: expires }, conn);
    }
    await repo.addHistory(orderId, waits ? 'pending_payment' : 'confirmed', phone ? 'Phone order' : '', input.userId, conn);
    return orderId;
  });

  let order = await repo.byId(id);
  if (order.payment_method === 'card') {
    try {
      const intent = await payments.createIntent(order);
      await repo.update(id, { payment_ref: intent.id });
      order = { ...(await repo.byId(id)), clientSecret: intent.client_secret };
    } catch (err) {
      console.error('Could not start card payment:', err.message);
      await close(id, 'expired', 'Card payment could not start');
      fail('payment', 'We could not reach the card payment service, and you have not been charged. Please try again in a minute.');
    }
  }
  if (order.status === 'confirmed') await announceConfirmed(order);
  if (order.payment_method === 'etransfer') await notify.customer('received', order);
  return order;
}

async function announceConfirmed(order) {
  await notify.customer('confirmed', order);
  await notify.newOrder(order);
}

/** End an unpaid order and free its portions. */
const close = (id, status, note, userId) => transaction(async (conn) => {
  const o = await repo.lockById(id, conn);
  if (!o || o.status !== 'pending_payment') return false;
  await repo.update(id, { status, hold_expires_at: null, cancel_reason: note }, conn);
  await repo.dropHolds(id, conn);
  await repo.addHistory(id, status, note, userId, conn);
  return true;
});

/**
 * Money has arrived. Runs once per payment however often it is called.
 * If the hold ran out first, stock is checked again: keep the order if it still fits, otherwise refund in full.
 */
async function markPaid(id, { provider, reference, amountCents, userId = null }, now = new Date()) {
  const outcome = await transaction(async (conn) => {
    const peek = await repo.byId(id, conn);
    if (!peek) return 'missing';
    await schedule.lockSlot(conn, peek.slot_date, peek.slot_start, [...portionsUsed(fromOrder(peek.items)).keys()]);
    const o = await repo.lockById(id, conn);
    const first = await query('INSERT IGNORE INTO payments (order_id,provider,reference,amount_cents) VALUES (?,?,?,?)', [id, provider, reference, amountCents], conn);
    if (!first.affectedRows) return 'repeat';
    if (o.paid_at) return 'refund_extra'; // a second, different payment for the same order
    await repo.update(id, { payment_status: 'paid', paid_at: now }, conn);
    if (['confirmed', 'cooking', 'ready', 'out_for_delivery', 'completed'].includes(o.status)) return 'paid_later';

    let fits = o.status === 'pending_payment' || o.status === 'expired';
    const holdLive = o.status === 'pending_payment' && o.hold_expires_at && o.hold_expires_at > now;
    if (fits && !holdLive) {
      const a = await availability.build({ now, from: o.slot_date, to: o.slot_date, exclude: id, conn });
      const w = a.days[0].windows.find((x) => x.start === o.slot_start);
      fits = Boolean(a.days[0].rules.open && a.days[0].rules[o.fulfilment] && w && w.left > 0 && o.slot_start_utc > now);
      if (fits) try { checkStock(a.days[0], fromOrder(o.items)); } catch { fits = false; }
    }
    await repo.dropHolds(id, conn);
    await repo.update(id, { status: fits ? 'confirmed' : 'cancelled', hold_expires_at: null, cancel_reason: fits ? '' : 'Payment arrived after the portions were released' }, conn);
    await repo.addHistory(id, fits ? 'confirmed' : 'cancelled', fits ? 'Payment received' : 'Paid too late, refunding', userId, conn);
    return fits ? 'confirmed' : 'too_late';
  });
  if (outcome === 'confirmed') await announceConfirmed(await repo.byId(id));
  if (outcome === 'too_late') {
    await refund(id, amountCents, 'Your portions were released before the payment arrived');
    await notify.customer('cancelled', await repo.byId(id));
  }
  if (outcome === 'refund_extra') console.error(`Order ${id} was paid twice. Refund payment ${reference} in ${provider}.`);
  return outcome;
}

/** Refund part or all. Cards go back through Stripe. Anything else is marked for the owner to send by hand. */
async function refund(id, cents, reason, userId = null) {
  const row = await transaction(async (conn) => {
    const o = await repo.lockById(id, conn);
    if (!o || !o.paid_at) fail('refund', 'This order has not been paid, so there is nothing to refund.');
    const pending = (await repo.refunds(id, conn)).filter((r) => r.status === 'pending').reduce((s, r) => s + r.amount_cents, 0);
    if (!Number.isInteger(cents) || cents <= 0 || cents > o.total_cents - o.refunded_cents - pending) fail('refund', `You can refund up to ${money.format(o.total_cents - o.refunded_cents - pending)}.`);
    const refundId = await repo.insert('refunds', { order_id: id, amount_cents: cents, reason, user_id: userId }, conn);
    return { order: o, refundId };
  });
  const card = row.order.payment_method === 'card' && row.order.payment_ref;
  if (!card) { await repo.update(id, { payment_status: 'refund_due' }); return 'by_hand'; }
  try {
    const r = await payments.refund(row.order.payment_ref, cents, row.refundId);
    await finishRefund(row.refundId, r.id);
    return 'done';
  } catch (err) {
    console.error(`Refund ${row.refundId} failed: ${err.message}`);
    await query("UPDATE refunds SET status='failed' WHERE id=?", [row.refundId]);
    await repo.update(id, { payment_status: 'refund_due' });
    return 'failed';
  }
}
/** Record that refund money has been sent, and tell the customer. */
async function finishRefund(refundId, reference = '') {
  const order = await transaction(async (conn) => {
    const [r] = await query("SELECT * FROM refunds WHERE id=? AND status<>'done' FOR UPDATE", [refundId], conn);
    if (!r) return null;
    const o = await repo.lockById(r.order_id, conn);
    const refunded = o.refunded_cents + r.amount_cents;
    await query("UPDATE refunds SET status='done', reference=? WHERE id=?", [reference, refundId], conn);
    await repo.update(o.id, { refunded_cents: refunded, payment_status: refunded >= o.total_cents ? 'refunded' : 'partly_refunded' }, conn);
    return { ...o, refunded_cents: refunded, amount: r.amount_cents };
  });
  if (order) await notify.customer('refunded', order, { suffix: refundId, amount: order.amount });
}

const cancellableUntil = (order, settings) => new Date(order.slot_start_utc.getTime() - settings.cancel_hours * 3600000);
const customerCanCancel = (order, settings, now = new Date()) => order.status === 'pending_payment' || (order.status === 'confirmed' && now <= cancellableUntil(order, settings));

/** Cancel and, when paid, refund whatever is left. */
async function cancel(id, reason, { userId = null } = {}) {
  const before = await repo.byId(id);
  if (before.status === 'pending_payment' && before.payment_method === 'card' && before.payment_ref && !(await payments.cancelIntent(before.payment_ref))) {
    fail('cancel', 'Your payment is going through right now. Please wait a minute, then try again.');
  }
  const o = await transaction(async (conn) => {
    const x = await repo.lockById(id, conn);
    if (['completed', 'cancelled', 'expired'].includes(x.status)) fail('cancel', 'This order can no longer be cancelled.');
    await repo.update(id, { status: 'cancelled', hold_expires_at: null, cancel_reason: reason }, conn);
    await repo.dropHolds(id, conn);
    await repo.addHistory(id, 'cancelled', reason, userId, conn);
    return x;
  });
  const left = o.total_cents - o.refunded_cents;
  const result = o.paid_at && left > 0 ? await refund(id, left, reason, userId) : 'none';
  if (o.courier_ref) await couriers.release(o).catch((err) => console.error(`Courier for ${o.number}: ${err.message}`)); // a failure shows on Today
  await notify.customer('cancelled', await repo.byId(id));
  return result;
}

/** Move to a new date and window under the normal stock and lead-time rules. */
async function reschedule(id, date, start, { userId = null, now = new Date() } = {}) {
  await transaction(async (conn) => {
    const o = await repo.byId(id, conn);
    if (!sched.isDate(date) || !sched.isTime(start)) fail('date', 'Please choose a day and a time.');
    await schedule.lockSlot(conn, date, start, [...portionsUsed(fromOrder(o.items)).keys()]);
    if ((await repo.lockById(id, conn)).status !== 'confirmed') fail('date', 'Only confirmed orders that are not cooking yet can be moved.');
    const a = await availability.build({ now, from: date, to: date, exclude: id, conn });
    const problem = sched.slotProblem({ day: a.days[0], start, method: o.fulfilment, now, leadHours: a.settings.lead_hours });
    if (problem) fail(problem.code, problem.message);
    checkStock(a.days[0], fromOrder(o.items));
    const w = a.days[0].windows.find((x) => x.start === start);
    await repo.update(id, { slot_date: date, slot_start: w.start, slot_end: w.end, slot_start_utc: w.startUtc, slot_end_utc: w.endUtc }, conn);
    await repo.addHistory(id, 'confirmed', `Moved from ${o.slot_date} ${o.slot_start} to ${date} ${start}`, userId, conn);
  });
  const moved = await repo.byId(id);
  if (moved.courier_ref) await couriers.release(moved).catch((err) => console.error(`Courier for ${moved.number}: ${err.message}`));
  await notify.customer('moved', moved, { suffix: `${date}T${start}` });
}

const FLOW = { pickup: ['confirmed', 'cooking', 'ready', 'completed'], delivery: ['confirmed', 'cooking', 'out_for_delivery', 'completed'] };
const nextStatus = (o) => { const f = FLOW[o.fulfilment]; const i = f.indexOf(o.status); return i >= 0 && i < f.length - 1 ? f[i + 1] : null; };

/** Move one step forward. `from` guards against two people tapping at once. */
async function advance(id, from, userId) {
  const order = await transaction(async (conn) => {
    const o = await repo.lockById(id, conn);
    const next = nextStatus(o);
    if (o.status !== from || !next) return null;
    await repo.update(id, { status: next }, conn);
    await repo.addHistory(id, next, '', userId, conn);
    return { ...o, status: next };
  });
  if (order && ['ready', 'out_for_delivery'].includes(order.status)) await notify.customer(order.status, order);
  return order;
}

/** Tidy up holds that have run out. Their portions were already free the moment they expired. */
async function expireHolds(now = new Date()) {
  const stale = await repo.list("status='pending_payment' AND hold_expires_at <= ?", [now], 'ORDER BY id LIMIT 100');
  let n = 0;
  for (const o of stale) {
    if (o.payment_method === 'card' && o.payment_ref) {
      try { if (!(await payments.cancelIntent(o.payment_ref))) { await sync(o, now); continue; } } catch (err) { console.error(`Could not cancel payment for ${o.number}: ${err.message}`); continue; }
    }
    if (await close(o.id, 'expired', 'Not paid in time')) { n += 1; if (o.payment_method === 'etransfer') await notify.customer('expired', o); }
  }
  return n;
}

/** Ask Stripe directly, in case its webhook is late. */
async function sync(order, now = new Date()) {
  if (order.payment_method !== 'card' || order.paid_at || !order.payment_ref || !payments.ready()) return;
  const pi = await payments.getIntent(order.payment_ref);
  if (pi && pi.status === 'succeeded') await markPaid(order.id, { provider: 'stripe', reference: pi.id, amountCents: pi.amount_received }, now);
}

/** Handle a verified Stripe event exactly once. */
async function handleEvent(event) {
  await query('INSERT IGNORE INTO webhook_events (id,type) VALUES (?,?)', [event.id, event.type]);
  const [row] = await query('SELECT processed_at FROM webhook_events WHERE id=?', [event.id]);
  if (row.processed_at) return 'repeat';
  let result = 'ignored';
  if (event.type === 'payment_intent.succeeded') {
    const pi = event.data.object;
    const order = await repo.byPaymentRef(pi.id);
    if (order) result = await markPaid(order.id, { provider: 'stripe', reference: pi.id, amountCents: pi.amount_received });
    else if (pi.metadata && pi.metadata.order_id) throw new Error('Order is not linked to this payment yet'); // Stripe retries
  }
  if (event.type === 'checkout.session.completed' && event.data.object.payment_status === 'paid' && event.data.object.metadata.catering_id) {
    await require('./catering').depositPaid(Number(event.data.object.metadata.catering_id), event.data.object.payment_intent);
    result = 'deposit';
  }
  await query('UPDATE webhook_events SET processed_at=UTC_TIMESTAMP() WHERE id=?', [event.id]);
  return result;
}

const LABEL = { pending_payment: 'Awaiting payment', confirmed: 'Confirmed', cooking: 'Cooking', ready: 'Ready', out_for_delivery: 'Out for delivery', completed: 'Completed', cancelled: 'Cancelled', expired: 'Not paid in time' };

module.exports = { OrderError, place, markPaid, refund, finishRefund, cancel, customerCanCancel, cancellableUntil, reschedule, advance, nextStatus, expireHolds, sync, handleEvent, close, LABEL, FLOW };
