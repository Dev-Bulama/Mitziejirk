'use strict';
/** Loads the customer's day, cart and live stock for every storefront page. */
const availability = require('../services/availability');
const cartService = require('../services/cart');
const sched = require('../services/scheduling');
const schedule = require('../repositories/schedule');
const orders = require('../repositories/orders');
const payments = require('../services/payments');

const cartOf = (req) => ({ ...cartService.empty(), ...(req.session.cart || {}) });
const flash = (req, type, message) => { req.session.flash = [...(req.session.flash || []), { type, message }]; };

/** Keep the chosen slot bookable. Returns messages about anything that had to change. */
function settle(cart, a) {
  const notes = [];
  let day = cart.date && a.day(cart.date);
  if (!day || !day.orderable) {
    if (cart.date && a.first) notes.push(`${sched.name.short(cart.date)} is no longer open for orders, so we moved you to ${sched.name.short(a.first.date)}. Please check your order.`);
    day = a.first; cart.date = day ? day.date : null; cart.start = null;
  }
  if (!day) return notes;
  if (!day.rules[cart.method]) {
    const other = cart.method === 'delivery' ? 'pickup' : 'delivery';
    if (day.rules[other]) { notes.push(`${sched.name.weekday(day.date)} is ${other} only, so we switched you to ${other}.`); cart.method = other; }
  }
  if (cart.start) {
    const w = day.windows.find((x) => x.start === cart.start);
    if (!w || !w.inTime || w.left <= 0) { notes.push('That time is no longer free. Please choose another.'); cart.start = null; }
  }
  return notes;
}

async function load(req, res, next) {
  try {
    const now = new Date();
    const [a, zones] = await Promise.all([availability.storefront(now), schedule.zones()]);
    const raw = cartOf(req);
    const before = JSON.stringify(raw);
    const notes = settle(raw, a);
    if (req.session.cart && JSON.stringify(raw) !== before) req.session.cart = raw;
    const discount = raw.code ? await orders.discount(raw.code, now) : null;
    req.shop = { a, zones, raw, view: () => cartService.view(raw, a, zones, discount) };
    const cart = req.shop.view();
    const menu = a.products.filter((p) => p.is_visible && p.price_cents !== null);
    Object.assign(res.locals, { s: a.settings, a, zones, cart, day: cart.day, menu, extras: cartService.extras(cart, menu, cart.day), oneTap: cartService.oneTap, payMethods: payments.methods(a.settings, cart.method), customer: req.session.customer || null, path: req.path, here: req.originalUrl });
    if (req.method === 'GET') {
      res.locals.flash = [...(req.session.flash || []), ...notes.map((message) => ({ type: 'info', message }))];
      if (req.session.flash) delete req.session.flash;
    }
    next();
  } catch (err) { next(err); }
}

const save = (req) => { req.session.cart = req.shop.raw; };
/** Only ever send people back to a page on this site. */
const back = (req, fallback = '/menu') => { const r = String((req.body && req.body.return) || ''); return /^\/(?![/\\])[^\r\n]*$/.test(r) ? r : fallback; };

module.exports = { load, save, back, flash, settle };
