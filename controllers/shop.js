'use strict';
const crypto = require('crypto');
const sched = require('../services/scheduling');
const cartService = require('../services/cart');
const availability = require('../services/availability');
const postal = require('../services/postal');
const payments = require('../services/payments');
const orders = require('../services/orders');
const orderRepo = require('../repositories/orders');
const catalog = require('../repositories/catalog');
const customers = require('../repositories/customers');
const config = require('../config');
const weekly = require('../services/weekly');
const { portionsUsed } = require('../services/stock');
const { save, back, flash, settle } = require('../middleware/shop');

const { text, list } = cartService;
const isEmail = (e) => e.length <= 190 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(e);
const isPhone = (p) => p.replace(/\D/g, '').length >= 10 && p.length <= 30;
const wantsJson = (req) => (req.get('accept') || '').includes('application/json');

async function home(req, res) {
  const { menu, day } = res.locals;
  const reviews = await catalog.approvedReviews();
  const featured = menu.find((p) => p.is_featured) || menu[0];
  const rank = { available: 0, low: 0, sold_out: 1, not_cooked: 2 };
  const popular = menu.filter((p) => p.is_popular && p !== featured).sort((x, y) => (day ? rank[day.dishes[x.id].state] - rank[day.dishes[y.id].state] : 0)).slice(0, 5);
  res.page('pages/home', { title: "Mitzie's Jerk Kitchen | Order Jamaican food ahead in Etobicoke", description: 'Jerk chicken, oxtail, curry goat and roti, cooked for the day you choose. Order at least 24 hours ahead for pickup or delivery in Etobicoke.', featured, popular, reviews, schema: 'restaurant', heroPage: true });
}

const matches = (p, q) => !q || `${p.name} ${p.description} ${p.category_name}`.toLowerCase().includes(q.toLowerCase());
function menuPage(req, res) {
  const q = text(req.query.q, 60);
  const spice = req.query.spice === '1';
  const dishes = res.locals.menu.filter((p) => matches(p, q) && (!spice || p.has_spice));
  const groups = [];
  for (const p of dishes) { let g = groups.find((x) => x.slug === p.category_slug); if (!g) groups.push(g = { slug: p.category_slug, name: p.category_name, dishes: [] }); g.dishes.push(p); }
  res.page('pages/menu', { title: "Menu | Mitzie's Jerk Kitchen", description: 'See what is cooking on the day you choose: jerk, stews and curries, fried and BBQ chicken, roti and soup.', groups, q, spice, schema: 'menu' });
}

function dishPage(req, res, next) {
  const dish = res.locals.menu.find((p) => p.slug === req.params.slug);
  if (!dish) return next();
  return res.page('pages/dish', { title: `${dish.name} | Mitzie's Jerk Kitchen`, description: `${dish.description} Order ahead for pickup or delivery in Etobicoke.`, dish, values: {}, error: null, schema: 'dish', shareImage: dish.image_key && !dish.image_key.startsWith('u/') ? `/img/dishes/${dish.image_key}-1200.jpg` : null });
}

/** Day, time, method and postal code: any of them, in one place. */
function setDay(req, res) {
  const c = req.shop.raw;
  const b = req.body;
  const hadItems = c.items.length > 0;
  if (b.date !== undefined && sched.isDate(b.date) && b.date !== c.date) {
    const d = req.shop.a.day(b.date);
    if (d && d.orderable) { c.date = b.date; if (!d.windows.some((w) => w.start === c.start && w.inTime && w.left > 0)) c.start = null; } else flash(req, 'error', 'That day is not open for orders. Please choose another.');
  }
  if (b.start !== undefined) c.start = sched.isTime(b.start) ? b.start : null;
  if (['pickup', 'delivery'].includes(b.method)) c.method = b.method;
  if (b.postal !== undefined) {
    const raw = text(b.postal, 10);
    const ok = postal.normalise(raw);
    c.postal = ok || raw.toUpperCase();
    if (raw && !ok) flash(req, 'error', 'That postal code does not look right. It should look like M8Z 2R7.');
  }
  for (const n of settle(c, req.shop.a)) flash(req, 'info', n);
  save(req);
  const v = req.shop.view();
  if (b.date !== undefined && hadItems && v.problems.length) flash(req, 'error', `Not everything in your order is available on ${sched.name.weekday(c.date)}. See your order for what to change.`);
  res.redirect(303, back(req));
}

function cartAdd(req, res) {
  const dish = res.locals.menu.find((p) => p.id === Number(req.body.productId));
  // Each "pick one" question has its own field name, so two on one dish do not cancel each other.
  const chosen = Object.entries(req.body).filter(([k]) => k === 'options' || k.startsWith('choice_')).flatMap(([, x]) => x);
  const c = req.shop.raw;
  const day = c.date && req.shop.a.day(c.date);
  let error = dish ? null : 'That dish is no longer on the menu.';
  if (!day) error = error || 'Please choose a day first.';
  if (!error) {
    const { line, error: bad } = cartService.buildLine(dish, { ...req.body, options: chosen });
    error = bad;
    if (line) {
      const inCart = portionsUsed(req.shop.view().lines); const already = inCart.get(dish.id)?.n || 0;
      const short = line.parts.find((p) => (inCart.get(p.productId)?.n || 0) + p.portions > day.dishes[p.productId].left);
      const { left, state } = day.dishes[dish.id];
      const name = sched.name.weekday(day.date);
      if (state === 'not_cooked') error = `We are not cooking ${dish.name} on ${name}.`;
      else if (state === 'sold_out') error = `${dish.name} is sold out for ${name}.`;
      else if (already + line.portions > left) error = already ? `Only ${left} left for ${name}, and you already have ${already}.` : `Only ${left} left for ${name}. Please lower the quantity.`;
      else if (short) error = `There is not enough ${short.name} left for ${name}. Please lower the quantity.`;
      else error = cartService.add(c, dish, { ...req.body, options: chosen });
    }
  }
  if (error) {
    if (!dish || req.body.quick) { flash(req, 'error', error); return res.redirect(303, back(req)); }
    return res.status(422).page('pages/dish', { title: `${dish.name} | Mitzie's Jerk Kitchen`, dish, values: req.body, error });
  }
  save(req);
  flash(req, 'added', `${dish.name} added to ${sched.name.weekday(c.date)}'s order.`);
  return res.redirect(303, back(req, '/cart'));
}

function cartUpdate(req, res) {
  const c = req.shop.raw;
  const i = c.items.findIndex((x) => x.id === req.body.id);
  if (i >= 0) {
    const qty = Number(req.body.qty);
    const p = req.shop.a.products.find((x) => x.id === c.items[i].productId);
    const name = p ? p.name : 'Dish';
    if (qty === 0) { c.items.splice(i, 1); flash(req, 'info', `${name} removed from your order.`); }
    else if (Number.isInteger(qty) && qty > 0 && qty <= cartService.MAX_QTY) { c.items[i].qty = qty; flash(req, 'quiet', `${name}: ${qty}.`); }
    save(req);
  }
  res.redirect(303, back(req, '/cart'));
}

function cartPage(req, res) { res.page('pages/cart', { title: "Your order | Mitzie's Jerk Kitchen", noindex: true }); }

/** Discount code and tip. */
function choices(req, res) {
  const c = req.shop.raw;
  if (req.body.code !== undefined) c.code = text(req.body.code, 30).toUpperCase();
  if (req.body.tip !== undefined) c.tip = req.body.tip === 'custom' ? `custom:${text(req.body.tipAmount, 10) || '0'}` : text(req.body.tip, 20);
  save(req);
  res.redirect(303, back(req, '/cart'));
}

/* ---------- checkout ---------- */
async function checkoutForm(req, res, { values = null, errors = {}, status = 200 } = {}) {
  let saved = [];
  if (req.session.customer) {
    const me = await customers.byId(req.session.customer.id);
    if (me) { saved = await customers.addresses(me.id); if (!values) { const [ad] = saved; values = { name: me.name, email: me.email, phone: me.phone, ...(ad ? { line1: ad.line1, unit: ad.unit, buzzer: ad.buzzer, city: ad.city, notes: ad.driver_notes } : {}) }; } }
  }
  res.status(status).page('pages/checkout', { title: "Checkout | Mitzie's Jerk Kitchen", noindex: true, values: values || {}, errors, saved, stripeKey: !payments.isFake() && payments.methods(res.locals.s, req.shop.raw.method).includes('card') ? config.stripe.publishableKey : '', fakePay: payments.isFake() });
}
async function checkoutPage(req, res) {
  if (!res.locals.cart.lines.length && !res.locals.cart.gone.length) return res.redirect('/cart');
  return checkoutForm(req, res);
}

function readContact(b) {
  const v = { name: text(b.name, 100), email: text(b.email, 190).toLowerCase(), phone: text(b.phone, 30), line1: text(b.line1, 190), unit: text(b.unit, 30), buzzer: text(b.buzzer, 30), city: text(b.city, 80), notes: text(b.notes, 300), dropOff: ['hand', 'door', 'lobby'].includes(b.dropOff) ? b.dropOff : 'hand', payment: text(b.payment, 20), consent: b.consent === '1', saveAddress: b.saveAddress === '1' };
  const errors = {};
  if (!v.name) errors.name = 'Enter your name.';
  if (!isEmail(v.email)) errors.email = 'Enter an email address like name@example.com.';
  if (!isPhone(v.phone)) errors.phone = 'Enter a phone number with the area code, like 416 555 0100.';
  return { v, errors };
}

async function checkout(req, res) {
  const c = req.shop.raw;
  if (req.body.tip !== undefined) c.tip = req.body.tip === 'custom' ? `custom:${text(req.body.tipAmount, 10) || '0'}` : text(req.body.tip, 20);
  if (req.body.postal !== undefined) c.postal = postal.normalise(req.body.postal) || text(req.body.postal, 10);
  save(req);
  const view = req.shop.view();
  const { v, errors } = readContact(req.body);
  if (!c.start) errors.window = 'Choose a time window.';
  if (c.method === 'delivery') {
    if (!v.line1) errors.line1 = 'Enter your street address.';
    if (!postal.normalise(c.postal)) errors.postal = 'Enter a postal code like M8Z 2R7.';
  }
  if (!v.payment) errors.payment = 'Choose how to pay.';
  // The card form needs JavaScript, which always asks for JSON. Without it, an order would hold food nobody can pay for.
  if (v.payment === 'card' && !payments.isFake() && !wantsJson(req)) errors.payment = 'The card form did not load, and you have not been charged. Reload the page, choose another way to pay, or call us.';
  if (view.problems.length || view.gone.length) errors.items = 'Some dishes in your order are not available that day. Change or remove them first.';
  const reject = async (errs) => {
    if (wantsJson(req)) return res.status(422).json({ errors: errs });
    Object.assign(res.locals, { cart: req.shop.view() });
    return checkoutForm(req, res, { values: { ...req.body, ...v }, errors: errs, status: 422 });
  };
  if (Object.keys(errors).length) return reject(errors);

  // Going back and paying again must not hold the portions twice.
  if (req.session.pending) {
    const old = await orderRepo.byId(req.session.pending);
    if (old && old.status === 'pending_payment' && old.payment_method === 'card') {
      if (old.payment_ref && !(await payments.cancelIntent(old.payment_ref))) { await orders.sync(old); return wantsJson(req) ? res.json({ url: `/order/${old.token}` }) : res.redirect(303, `/order/${old.token}`); }
      await orders.close(old.id, 'expired', 'Checkout started again');
    }
    delete req.session.pending;
  }
  let order;
  try {
    order = await orders.place({
      date: c.date, start: c.start, method: c.method, items: c.items.map((i) => ({ ...i })), code: c.code, tip: c.tip, shownTotal: req.body.shownTotal,
      name: v.name, email: v.email, phone: v.phone, consent: v.consent, payment: v.payment, saveAddress: v.saveAddress && Boolean(req.session.customer),
      address: { line1: v.line1, unit: v.unit, buzzer: v.buzzer, city: v.city, postal: c.postal, notes: v.notes, dropOff: v.dropOff }
    });
  } catch (err) {
    if (!(err instanceof orders.OrderError)) throw err;
    const fresh = await availability.storefront(new Date()); // show the stock as it is now, not as it was
    Object.assign(req.shop, { a: fresh });
    return reject({ [err.field]: err.message });
  }
  const url = `/order/${order.token}`;
  if (order.payment_method === 'card') req.session.pending = order.id;
  else delete req.session.cart;
  if (wantsJson(req)) return res.json({ url, clientSecret: order.clientSecret || null });
  return res.redirect(303, url);
}

/* ---------- after ordering ---------- */
async function findOrder(req, res, next) {
  const token = String(req.params.token);
  req.order = /^[a-f0-9]{40}$/.test(token) ? await orderRepo.byToken(token) : null;
  if (!req.order) return next('router');
  return next();
}
async function orderPage(req, res) {
  let o = req.order;
  if (o.status === 'pending_payment' && o.payment_method === 'card') {
    try { await orders.sync(o); } catch (err) { console.error('Payment check failed:', err.message); }
    o = await orderRepo.byId(o.id);
  }
  if (o.paid_at && req.session.pending === o.id) { delete req.session.pending; delete req.session.cart; }
  if (!req.session.cart) { Object.assign(req.shop.raw, cartService.empty(), { date: req.shop.raw.date }); res.locals.cart = req.shop.view(); }
  const st = res.locals.s;
  const steps = [['received', 'Received'], ['confirmed', 'Confirmed'], ['cooking', 'Cooking'], ...(o.fulfilment === 'pickup' ? [['ready', 'Ready']] : [['out_for_delivery', 'Out for delivery']]), ['completed', 'Completed']];
  const at = o.status === 'pending_payment' ? 0 : steps.findIndex(([k]) => k === o.status);
  const repeat = o.weekly_key ? await weekly.byId(Number(o.weekly_key.split(':')[0])) : await weekly.bySource(o.id);
  const canRepeat = !repeat && o.email && !['cancelled', 'expired'].includes(o.status) ? weekly.methods(st, o.fulfilment) : [];
  res.page('pages/order', { repeat, canRepeat, title: `Order ${o.number} | Mitzie's Jerk Kitchen`, noindex: true, o, steps, at, canCancel: orders.customerCanCancel(o, st), cancelUntil: orders.cancellableUntil(o, st), fakePay: payments.isFake(), label: orders.LABEL[o.status] });
}
async function orderCancel(req, res) {
  if (!orders.customerCanCancel(req.order, res.locals.s)) flash(req, 'error', 'It is too late to cancel online. Please call the kitchen.');
  else {
    try { await orders.cancel(req.order.id, 'Cancelled by customer'); } catch (err) { if (!(err instanceof orders.OrderError)) throw err; flash(req, 'error', err.message); }
  }
  res.redirect(303, `/order/${req.order.token}`);
}
/* weekly orders: the secret link is the key, as it is for one order */
async function weeklyStart(req, res) {
  const o = req.order;
  try {
    if (['cancelled', 'expired'].includes(o.status) || o.weekly_key) throw new orders.OrderError('items', 'This order cannot be repeated.');
    const w = await weekly.start(o, String(req.body.payment));
    return res.redirect(303, `/weekly/${w.token}`);
  } catch (err) { if (!(err instanceof orders.OrderError)) throw err; flash(req, 'error', err.message); return res.redirect(303, `/order/${o.token}`); }
}
async function weeklyPage(req, res, next) {
  const w = await weekly.byToken(req.params.token);
  if (!w) return next('router');
  return res.page('pages/weekly', { title: "Your weekly order | Mitzie's Jerk Kitchen", noindex: true, w, nextDate: w.status === 'stopped' ? null : await weekly.next(w), runs: await weekly.runs(w.id), ahead: weekly.ahead(res.locals.s) });
}
async function weeklyChange(req, res, next) {
  const w = await weekly.byToken(req.params.token);
  if (!w) return next('router');
  const to = { pause: 'paused', resume: 'active', stop: 'stopped' }[req.body.action];
  if (to) { await weekly.setStatus(w.id, to); flash(req, 'info', { paused: 'Paused. We will not place new orders until you start it again.', active: 'Your weekly order is on again.', stopped: 'Stopped. We will not place any more orders.' }[to]); }
  if (req.body.action === 'skip') flash(req, 'info', (await weekly.skip(w, String(req.body.date))) ? `We will skip ${sched.name.short(String(req.body.date))}.` : 'That week has already been handled.');
  return res.redirect(303, `/weekly/${w.token}`);
}
/** Development only: stands in for Stripe. */
async function fakePayment(req, res, next) {
  if (!payments.isFake()) return next('router');
  await orders.handleEvent({ id: `evt_fake_${crypto.randomUUID()}`, type: 'payment_intent.succeeded', data: { object: { id: req.order.payment_ref, amount_received: req.order.total_cents, metadata: {} } } });
  return res.redirect(303, `/order/${req.order.token}`);
}
function calendarFile(req, res) {
  const o = req.order;
  const st = res.locals.s;
  const z = (d) => d.toISOString().replace(/[-:]|\.\d+/g, '');
  const e = (t) => String(t).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
  const where = o.fulfilment === 'pickup' ? `${st.street}, ${st.city}, ${st.province} ${st.postal_code}` : `${o.address_line1}, ${o.address_city} ${o.address_postal}`;
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mitzies Jerk Kitchen//Orders//EN', 'BEGIN:VEVENT', `UID:${o.number}@mitziesjerkkitchen.ca`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(o.slot_start_utc)}`, `DTEND:${z(o.slot_end_utc)}`,
    `SUMMARY:${e(`${o.fulfilment === 'pickup' ? 'Pick up' : 'Delivery of'} order ${o.number}, ${st.business_name}`)}`, `LOCATION:${e(where)}`, `DESCRIPTION:${e(`${config.siteUrl}/order/${o.token}`)}`, 'END:VEVENT', 'END:VCALENDAR'];
  res.type('text/calendar').attachment(`order-${o.number}.ics`).send(body.join('\r\n'));
}

const trackPage = (req, res) => res.page('pages/track', { title: "Track your order | Mitzie's Jerk Kitchen", description: 'Check your order with your order number and phone or email.', values: {}, error: null });
async function track(req, res) {
  const number = text(req.body.number, 14).toUpperCase().replace(/\s/g, '').replace(/^(?!MJ-)(MJ)?/, 'MJ-');
  const contact = text(req.body.contact, 190).toLowerCase();
  const digits = contact.replace(/\D/g, '').slice(-10);
  const o = await orderRepo.get('number=?', [number]);
  if (o && contact && (o.email.toLowerCase() === contact || (digits.length === 10 && o.phone.replace(/\D/g, '').slice(-10) === digits))) return res.redirect(303, `/order/${o.token}`);
  return res.status(404).page('pages/track', { title: "Track your order | Mitzie's Jerk Kitchen", values: req.body, error: 'We could not find that order. Check the number in your confirmation email, and use the same phone or email you ordered with.' });
}

module.exports = { weeklyStart, weeklyPage, weeklyChange, text, list, isEmail, isPhone, home, menuPage, dishPage, setDay, cartAdd, cartUpdate, cartPage, choices, checkoutPage, checkout, findOrder, orderPage, orderCancel, fakePayment, calendarFile, trackPage, track };
