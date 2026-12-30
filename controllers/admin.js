'use strict';
const bcrypt = require('bcryptjs');
const repo = require('../repositories/admin');
const orderRepo = require('../repositories/orders');
const schedule = require('../repositories/schedule');
const catalog = require('../repositories/catalog');
const customersRepo = require('../repositories/customers');
const settingsRepo = require('../repositories/settings');
const defaults = require('../config/defaults');
const COURIERS = require('../config/couriers');
const couriers = require('../services/couriers');
const weekly = require('../services/weekly');
const orders = require('../services/orders');
const payments = require('../services/payments');
const catering = require('../services/catering');
const availability = require('../services/availability');
const sched = require('../services/scheduling');
const money = require('../services/money');
const uploads = require('../services/uploads');
const { text, list, isEmail, isPhone } = require('./shop');
const { homeFor } = require('../middleware/admin');

const today = () => sched.today(new Date());
const dateOr = (d, fallback) => (sched.isDate(d) ? d : fallback);
const say = (req, message, type = 'good') => { req.session.adminFlash = [...(req.session.adminFlash || []), { type, message }]; };
const back = (req, res, fallback) => { const r = String(req.body.return || ''); res.redirect(303, /^\/admin(?![^/?])[^\r\n]*$/.test(r) ? r : fallback); };
const page = (res, view, title, data) => res.page(`admin/${view}`, { title, ...data });
/** Run an action, showing expected problems as a message instead of an error page. */
async function attempt(req, work, good) {
  try { const r = await work(); if (good) say(req, good); return r === undefined ? true : r; } catch (err) {
    if (err instanceof orders.OrderError || err.friendly) { say(req, err.message, 'error'); return false; }
    throw err;
  }
}
const friendly = (message) => Object.assign(new Error(message), { friendly: true });
const need = (ok, message) => { if (!ok) throw friendly(message); };

/* ---------- signing in ---------- */
const DUMMY = bcrypt.hashSync('not a real password', 12);
const loginPage = (req, res) => (req.session.admin ? res.redirect('/admin') : res.page('admin/login', { title: 'Sign in', error: null }));
async function login(req, res, next) {
  const user = await repo.userByEmail(text(req.body.email, 190).toLowerCase());
  const ok = await bcrypt.compare(String(req.body.password || '').slice(0, 72), user ? user.password_hash : DUMMY); // same time either way
  if (!user || !ok) { await repo.audit(null, 'sign-in failed', text(req.body.email, 100)); return res.status(401).page('admin/login', { title: 'Sign in', error: 'That email and password do not match.' }); }
  const go = req.session.adminNext;
  return req.session.regenerate(async (err) => {
    if (err) return next(err);
    req.session.admin = { id: user.id };
    req.session.cookie.maxAge = 14 * 24 * 3600000;
    try { await repo.signedIn(user.id); await repo.audit(user.id, 'signed in'); } catch (e) { return next(e); }
    return res.redirect(303, go && go.startsWith('/admin') ? go : homeFor(user.role));
  });
}
const logout = (req, res, next) => req.session.destroy((err) => (err ? next(err) : res.redirect(303, '/admin/login')));
async function poll(req, res) { const r = await repo.latest(Number(req.query.since) || 0); res.json({ latest: Number(r.latest), fresh: Number(r.fresh) }); }

/* ---------- today, cook sheet, orders ---------- */
async function todayPage(req, res) {
  const date = dateOr(req.query.date, today());
  const [rows, todo, tomorrow] = await Promise.all([orderRepo.list("slot_date=? AND status IN ('confirmed','cooking','ready','out_for_delivery','completed')", [date]), repo.todo(), orderRepo.cookSheet(sched.addDays(date, 1))]);
  const s = await settingsRepo.all();
  page(res, 'today', 'Today', { noPayment: ['pickup', 'delivery'].some((m) => !payments.methods(s, m).length), date, isToday: date === today(), rows, todo, tomorrow, next: orders.nextStatus });
}
async function cookSheet(req, res) {
  const date = dateOr(req.query.date, sched.addDays(today(), 1));
  page(res, 'cook-sheet', `Cook sheet, ${sched.name.short(date)}`, { sheet: await orderRepo.cookSheet(date), date });
}
async function ordersPage(req, res) {
  const f = { date: dateOr(req.query.date, ''), status: text(req.query.status, 20), method: ['pickup', 'delivery'].includes(req.query.method) ? req.query.method : '', q: text(req.query.q, 60) };
  const where = ['1=1']; const params = [];
  if (f.date) { where.push('slot_date=?'); params.push(f.date); } else if (!f.q && !f.status) { where.push('slot_date>=?'); params.push(today()); }
  if (f.status && orders.LABEL[f.status]) { where.push('status=?'); params.push(f.status); } else if (!f.q) where.push("status NOT IN ('expired','cancelled')");
  if (f.method) { where.push('fulfilment=?'); params.push(f.method); }
  if (f.q) { where.push('(number LIKE ? OR name LIKE ? OR phone LIKE ? OR email LIKE ?)'); params.push(...Array(4).fill(`%${f.q}%`)); }
  page(res, 'orders', 'Orders', { rows: await orderRepo.list(where.join(' AND '), params, 'ORDER BY slot_start_utc, id LIMIT 200'), f, LABEL: orders.LABEL });
}
async function loadOrder(req, res, next) { req.order = await orderRepo.byId(Number(req.params.id)); return req.order ? next() : next('router'); }
const driverMay = (req) => req.user.role !== 'driver' || (req.order.driver_id === req.user.id && req.order.fulfilment === 'delivery');
async function orderPage(req, res, next) {
  const o = req.order;
  if (!driverMay(req)) return next('router');
  const from = today();
  const [history, refunds, drivers, a] = await Promise.all([orderRepo.history(o.id), orderRepo.refunds(o.id), repo.drivers(), availability.build({ now: new Date(), from, to: sched.addDays(from, res.locals.s.horizon_days), exclude: o.id })]);
  return page(res, 'order', `Order ${o.number}`, { o, COURIERS, courierReady: couriers.ready(), COURIER_STATUS: couriers.STATUS, history, refunds, drivers, a, moveTo: dateOr(req.query.move, ''), LABEL: orders.LABEL, next: orders.nextStatus(o) });
}
async function orderAdvance(req, res, next) {
  if (!driverMay(req)) return next('router');
  if (req.user.role === 'driver' && !['cooking', 'out_for_delivery'].includes(req.order.status)) { say(req, 'The kitchen has not finished this order yet.', 'error'); return back(req, res, '/admin/delivery'); }
  const moved = await orders.advance(req.order.id, String(req.body.from), req.user.id);
  say(req, moved ? `${moved.number}: ${orders.LABEL[moved.status]}.` : 'Someone already updated that order.', moved ? 'good' : 'error');
  if (moved && moved.status === 'cooking' && moved.fulfilment === 'delivery' && moved.paid_at && !moved.driver_id && !moved.courier && res.locals.s.courier_auto && couriers.ready()) {
    await attempt(req, async () => { const o = await couriers.book(moved.id); await repo.audit(req.user.id, 'courier booked automatically', `${o.number} ${money.format(o.courier_cents)}`); say(req, `Uber Direct booked for ${money.format(o.courier_cents)}.`); });
  }
  return back(req, res, `/admin/orders/${req.order.id}`);
}
async function orderPaid(req, res) {
  const o = req.order;
  const provider = o.payment_method === 'pickup' ? 'cash' : 'etransfer';
  if (o.payment_method === 'card') say(req, 'Card payments confirm themselves.', 'error');
  else if (!o.paid_at) {
    const r = await orders.markPaid(o.id, { provider, reference: o.number, amountCents: o.total_cents, userId: req.user.id });
    await repo.audit(req.user.id, 'marked paid', `${o.number} ${provider}`);
    say(req, r === 'too_late' ? `${o.number} was paid too late and the food is gone. Please send the money back.` : `${o.number} is paid.`, r === 'too_late' ? 'error' : 'good');
  }
  back(req, res, `/admin/orders/${o.id}`);
}
async function orderCancel(req, res) {
  const r = await attempt(req, () => orders.cancel(req.order.id, text(req.body.reason, 200) || 'Cancelled by the kitchen', { userId: req.user.id }));
  if (r) { await repo.audit(req.user.id, 'cancelled order', req.order.number); say(req, { none: 'Order cancelled.', done: 'Order cancelled and refunded.', by_hand: 'Order cancelled. Please send the refund yourself, then mark it as sent.', failed: 'Order cancelled, but the card refund failed. Try again from Stripe.' }[r], r === 'failed' ? 'error' : 'good'); }
  res.redirect(303, `/admin/orders/${req.order.id}`);
}
async function orderRefund(req, res) {
  const cents = money.parse(req.body.amount);
  const r = await attempt(req, async () => { need(cents, 'Enter an amount like 5.00.'); return orders.refund(req.order.id, cents, text(req.body.reason, 200), req.user.id); });
  if (r) { await repo.audit(req.user.id, 'refunded', `${req.order.number} ${money.format(cents)}`); say(req, r === 'done' ? `${money.format(cents)} refunded.` : r === 'by_hand' ? 'Now send the money yourself, then mark it as sent.' : 'The card refund failed. Please refund it in Stripe, then mark it as sent.', r === 'failed' ? 'error' : 'good'); }
  res.redirect(303, `/admin/orders/${req.order.id}`);
}
async function refundSent(req, res) {
  const refund = (await orderRepo.refunds(req.order.id)).find((r) => r.id === Number(req.body.refund));
  if (refund) { await orders.finishRefund(refund.id, 'by hand'); await repo.audit(req.user.id, 'refund sent by hand', `${req.order.number} ${money.format(refund.amount_cents)}`); say(req, 'Marked as sent. We emailed the customer.'); }
  back(req, res, `/admin/orders/${req.order.id}`);
}
async function orderMove(req, res) {
  const ok = await attempt(req, () => orders.reschedule(req.order.id, String(req.body.date), String(req.body.start), { userId: req.user.id }), 'Order moved. We emailed the customer.');
  if (ok) await repo.audit(req.user.id, 'moved order', `${req.order.number} to ${req.body.date} ${req.body.start}`);
  res.redirect(303, `/admin/orders/${req.order.id}`);
}
/** A customer will tap this, so only a real https address is kept. */
function webLink(v) { try { const u = new URL(v); return u.protocol === 'https:' && u.hostname.includes('.') && u.href.length <= 500 ? u.href : ''; } catch { return ''; } }
/** One choice: nobody, one of our drivers (a number), or a delivery partner (a key from config/couriers.js). */
async function orderDriver(req, res) {
  const o = req.order; const who = String(req.body.driver || '');
  await attempt(req, async () => {
    need(o.fulfilment === 'delivery' && !['cancelled', 'expired'].includes(o.status), 'This order does not need a delivery.');
    need(!o.courier_ref, 'Cancel the Uber courier first.');
    const set = { courier_status: '', courier_note: '', driver_id: null, courier: '', courier_url: '', courier_cents: null }; let name = 'nobody';
    if (Object.hasOwn(COURIERS, who)) {
      const link = String(req.body.track || '').trim(); const cost = String(req.body.cost || '').trim();
      Object.assign(set, { courier: who, courier_url: link && webLink(link), courier_cents: cost ? money.parse(cost) : null }); name = COURIERS[who];
      need(!link || set.courier_url, 'Copy the whole tracking link. It starts with https://');
      need(!cost || set.courier_cents !== null, 'Enter the courier cost like 9.50.');
    } else if (who) {
      const d = (await repo.drivers()).find((x) => x.id === Number(who)); need(d, 'Choose someone from the list.');
      set.driver_id = d.id; name = d.name;
    }
    await orderRepo.update(o.id, set);
    await repo.audit(req.user.id, 'set delivery', `${o.number} to ${name}`);
  }, 'Delivery saved.');
  return back(req, res, `/admin/orders/${o.id}`);
}
/** Uber Direct, booked by the site: ask the price, book, or cancel. */
async function orderCourier(req, res) {
  const o = req.order;
  await attempt(req, async () => {
    if (req.body.action === 'price') say(req, `Uber Direct would cost ${money.format((await couriers.quote(o)).fee)} right now. Nothing is booked yet.`);
    if (req.body.action === 'book') { const b = await couriers.book(o.id); await repo.audit(req.user.id, 'courier booked', `${b.number} ${money.format(b.courier_cents)}`); say(req, `Uber Direct booked for ${money.format(b.courier_cents)}.`); }
    if (req.body.action === 'cancel') { await couriers.release(o); await repo.audit(req.user.id, 'courier cancelled', o.number); say(req, 'Courier cancelled. Uber may still charge you, so check your Uber Direct page.'); }
  });
  back(req, res, `/admin/orders/${o.id}`);
}
/* weekly orders */
async function weeklyList(req, res) {
  const rows = await weekly.list();
  for (const w of rows) { w.next = w.status === 'active' ? await weekly.next(w) : null; [w.last] = await weekly.runs(w.id); }
  page(res, 'weekly', 'Weekly orders', { rows });
}
async function weeklyChange(req, res) {
  const to = { pause: 'paused', resume: 'active', stop: 'stopped' }[req.body.action];
  if (to) { await weekly.setStatus(Number(req.params.id), to); await repo.audit(req.user.id, `weekly order ${to}`, req.params.id); say(req, 'Saved. The customer is not told, so please let them know.'); }
  res.redirect(303, '/admin/weekly');
}
/* phone orders */
async function phoneForm(req, res, extra = {}) {
  const from = today();
  const a = await availability.build({ now: new Date(), from, to: sched.addDays(from, res.locals.s.horizon_days) });
  const open = a.days.filter((d) => d.orderable);
  const day = a.day(dateOr(req.query.date || req.body.date, '')) || open[0] || null;
  const menu = a.products.filter((p) => p.is_visible && p.price_cents !== null && !p.groups.some((g) => g.min_select > 0));
  page(res, 'phone-order', 'Add a phone order', { a, open, day, menu, values: {}, error: null, ...extra });
}
async function phoneSave(req, res) {
  const b = req.body;
  const items = Object.entries(b).filter(([k, v]) => k.startsWith('q_') && Number(v) > 0).map(([k, v]) => { const [, productId, sizeId, spice] = k.split('_'); return { productId, sizeId, spice: spice || '', options: [], qty: Number(v), notes: '' }; });
  if (items[0]) items[0].notes = text(b.notes, 200);
  try {
    need(text(b.name, 100), 'Enter the customer\'s name.');
    need(isPhone(text(b.phone, 30)), 'Enter a phone number with the area code.');
    need(!b.email || isEmail(text(b.email, 190)), 'Check the email address, or leave it empty.');
    need(b.payment !== 'etransfer' || res.locals.s.etransfer_email, 'Add your e-Transfer email in Settings first.');
    const o = await orders.place({ source: 'phone', userId: req.user.id, date: b.date, start: b.start, method: b.method, items, name: text(b.name, 100), phone: text(b.phone, 30), email: text(b.email, 190).toLowerCase(), payment: b.payment, tip: '0', address: { line1: text(b.line1, 190), unit: text(b.unit, 30), postal: b.postal, notes: text(b.driver_notes, 300) } });
    await repo.audit(req.user.id, 'phone order', o.number);
    say(req, `Order ${o.number} added. Total ${money.format(o.total_cents)}.`);
    return res.redirect(303, `/admin/orders/${o.id}`);
  } catch (err) {
    if (!(err instanceof orders.OrderError) && !err.friendly) throw err;
    res.status(422);
    return phoneForm(req, res, { values: b, error: err.message });
  }
}

/* ---------- calendar ---------- */
async function calendar(req, res) {
  const from = today();
  const a = await availability.build({ now: new Date(), from, to: sched.addDays(from, 34) });
  const counts = Object.fromEntries(a.days.map((d) => [d.date, d.windows.reduce((n, w) => n + (w.max - w.left), 0)]));
  page(res, 'calendar', 'Calendar', { a, counts, hours: await schedule.hours(), overrides: await schedule.overrides(from, sched.addDays(from, 34)) });
}
async function dayToggle(req, res) {
  const { date } = req.params;
  if (!sched.isDate(date)) return res.redirect(303, '/admin/calendar');
  const n = await schedule.ordersOn(date);
  if (req.body.action === 'close') {
    if (n && req.body.sure !== '1') return page(res.status(409), 'calendar-confirm', 'Orders on this day', { date, n });
    const old = (await schedule.overrides(date, date))[date] || {};
    await schedule.saveOverride({ ...old, date, is_closed: 1, opens: old.opens || null, closes: old.closes || null, pickup: old.pickup ?? null, delivery: old.delivery ?? null, note: text(req.body.note, 120) || old.note });
    say(req, `${sched.name.short(date)} is closed.${n ? ` ${n} ${n === 1 ? 'order is' : 'orders are'} still booked: please move or cancel ${n === 1 ? 'it' : 'them'}.` : ''}`, n ? 'error' : 'good');
  } else {
    const old = (await schedule.overrides(date, date))[date];
    const base = (await schedule.hours()).find((h) => h.weekday === sched.weekday(date));
    if (base.is_open && !(old && (old.opens || old.pickup !== null))) await schedule.removeOverride(date);
    else await schedule.saveOverride({ date, is_closed: 0, opens: (old && old.opens) || base.opens || '12:00', closes: (old && old.closes) || base.closes || '17:00', pickup: (old && old.pickup) ?? 1, delivery: (old && old.delivery) ?? base.delivery, note: (old && old.note) || '' });
    say(req, `${sched.name.short(date)} is open.`);
  }
  await repo.audit(req.user.id, `day ${req.body.action}`, date);
  return res.redirect(303, n && req.body.action === 'close' ? `/admin/orders?date=${date}` : '/admin/calendar');
}
async function dayPage(req, res, next) {
  const { date } = req.params;
  if (!sched.isDate(date)) return next('router');
  const a = await availability.build({ now: new Date(), from: date, to: date });
  return page(res, 'calendar-day', sched.name.full(date), { d: a.days[0], o: (await schedule.overrides(date, date))[date] || null, n: await schedule.ordersOn(date) });
}
const readHours = (b, p = '') => {
  const opens = b[`${p}opens`]; const closes = b[`${p}closes`];
  need(sched.isTime(opens) && sched.isTime(closes) && opens < closes, 'Closing time must be after opening time.');
  need(b[`${p}pickup`] || b[`${p}delivery`], 'Choose pickup, delivery or both.');
  return { opens, closes, pickup: b[`${p}pickup`] ? 1 : 0, delivery: b[`${p}delivery`] ? 1 : 0 };
};
async function daySave(req, res) {
  const { date } = req.params;
  if (!sched.isDate(date)) return res.redirect(303, '/admin/calendar');
  await attempt(req, async () => {
    const h = readHours(req.body);
    await schedule.saveOverride({ date, is_closed: 0, ...h, note: text(req.body.note, 120) });
    for (const [k, v] of Object.entries(req.body)) if (/^max_\d\d:\d\d$/.test(k)) await schedule.setWindowLimit(date, k.slice(4), v === '' ? null : Math.max(0, Math.min(200, Number(v) || 0)));
    await repo.audit(req.user.id, 'changed day', date);
  }, `${sched.name.short(date)} saved.`);
  return res.redirect(303, `/admin/calendar/${date}`);
}
async function hoursSave(req, res) {
  await attempt(req, async () => {
    const rows = [0, 1, 2, 3, 4, 5, 6].map((w) => (req.body[`w${w}_open`] ? { weekday: w, is_open: 1, ...readHours(req.body, `w${w}_`) } : { weekday: w, is_open: 0, opens: null, closes: null, pickup: 0, delivery: 0 }));
    for (const r of rows) await schedule.saveHours(r);
    await repo.audit(req.user.id, 'changed weekly hours');
  }, 'Weekly hours saved.');
  res.redirect(303, '/admin/calendar');
}

/* ---------- menu ---------- */
const menuPage = async (req, res) => page(res, 'menu', 'Menu', { products: await catalog.products(), groups: await catalog.optionGroups() });
async function dishForm(req, res, next, extra = {}) {
  const id = Number(req.params.id) || 0;
  const dishes = await catalog.products();
  const p = id ? dishes.find((x) => x.id === id) : { parts: [], sizes: [{ name: 'Regular', add_cents: 0, portions: 1 }], groups: [], days: [0, 1, 2, 3, 4, 5, 6], is_visible: 0 };
  if (!p) return next('router');
  return page(res, 'dish', p.name || 'New dish', { p, dishes, cats: await catalog.categories(), groups: await catalog.optionGroups(), error: null, ...extra });
}
async function dishSave(req, res, next) {
  const id = Number(req.params.id) || 0;
  const b = req.body;
  try {
    const old = id ? (await catalog.products()).find((x) => x.id === id) : null;
    if (id && !old) return next('router');
    const name = text(b.name, 100); need(name, 'Enter a name.');
    const price = b.price ? money.parse(b.price) : null; need(!b.price || price !== null, 'Enter the price like 14.99.');
    const compare = b.compare ? money.parse(b.compare) : null; need(!b.compare || compare > price, 'The old price must be higher than the price now. Leave it empty if there is no sale.');
    need(!b.is_visible || price, 'Add a price before you show this dish.');
    const cat = (await catalog.categories()).find((c) => c.id === Number(b.category_id)); need(cat, 'Choose a section.');
    const slug = old ? old.slug : name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); need(slug, 'Use letters in the name.');
    need(!(await catalog.slugTaken(slug, id)), 'There is already a dish with that name.');
    const names = list(b.size_name); const adds = list(b.size_add); const por = list(b.size_portions);
    const sizes = names.map((n, i) => ({ name: text(n, 40), add_cents: adds[i] ? money.parse(adds[i]) : 0, portions: Math.max(1, Math.min(20, Number(por[i]) || 1)) })).filter((s) => s.name);
    need(sizes.length, 'Keep at least one size.'); need(sizes.every((s) => s.add_cents !== null), 'Enter size prices like 3.00.'); need(new Set(sizes.map((s) => s.name.toLowerCase())).size === sizes.length, 'Each size needs its own name.');
    const amounts = list(b.part_portions); const all = await catalog.products();
    const parts = list(b.part_dish).map((d, i) => ({ productId: Number(d), portions: Number(amounts[i]) })).filter((x) => x.productId);
    need(parts.every((x) => Number.isInteger(x.portions) && x.portions > 0 && x.portions <= 50), 'Enter how many portions of each dish go in the pack.');
    need(parts.every((x) => all.some((d) => d.id === x.productId && !d.parts.length && d.id !== id)), 'A pack can only hold normal dishes, not another pack.');
    need(new Set(parts.map((x) => x.productId)).size === parts.length, 'List each dish in the pack once.');
    need(!parts.length || !all.some((d) => d.parts.some((x) => x.productId === id)), 'This dish is inside another pack, so it cannot be a pack itself.');
    const days = list(b.days).map(Number).filter((d) => d >= 0 && d <= 6); need(days.length, 'Choose at least one day.');
    const limit = b.daily_limit === '' || b.daily_limit === undefined ? null : Number(b.daily_limit); need(limit === null || (Number.isInteger(limit) && limit >= 0 && limit <= 1000), 'Enter portions as a whole number.');
    let image = old ? old.image_key : '';
    if (req.file) image = await uploads.savePhoto(req.file.buffer);
    need(!image || text(b.image_alt, 200), 'Describe the photo, for people who cannot see it.');
    const saved = await catalog.save(id, { category_id: cat.id, slug, name, description: text(b.description, 500), price_cents: price, compare_at_cents: compare, is_visible: b.is_visible ? 1 : 0, is_featured: b.is_featured ? 1 : 0, is_popular: b.is_popular ? 1 : 0, has_spice: b.has_spice ? 1 : 0, image_key: image, image_alt: text(b.image_alt, 200), daily_limit: limit, days_cooked: days.join(','), allergens: text(b.allergens, 300), is_extra: b.is_extra ? 1 : 0 }, sizes, list(b.groups).map(Number).filter(Boolean), parts);
    await repo.audit(req.user.id, id ? 'changed dish' : 'added dish', `${name} ${price === null ? '' : money.format(price)}`);
    say(req, `${name} saved.`);
    return res.redirect(303, `/admin/menu/${saved}`);
  } catch (err) {
    if (!err.friendly) throw err;
    res.status(422);
    return dishForm(req, res, next, { error: err.message });
  }
}
async function dishVisible(req, res) {
  const on = req.body.on === '1';
  const r = await catalog.setVisible(Number(req.params.id), on ? 1 : 0);
  say(req, r.affectedRows ? (on ? 'Now on the menu.' : 'Hidden from the menu.') : 'Add a price before you show this dish.', r.affectedRows ? 'good' : 'error');
  await repo.audit(req.user.id, on ? 'showed dish' : 'hid dish', req.params.id);
  back(req, res, '/admin/menu');
}
async function groupSave(req, res) {
  await attempt(req, async () => {
    const name = text(req.body.name, 80); const min = Number(req.body.min); let max = Number(req.body.max);
    need(name, 'Name the choice, for example "Choose your meats".');
    const options = String(req.body.options || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = l.match(/^(.*?)(?:\s*\+\s*\$?(\d+(?:\.\d{1,2})?))?$/); return { name: text(m[1], 80), add_cents: m[2] ? money.parse(m[2]) : 0 }; });
    need(options.length >= 1, 'Add at least one option, one per line.');
    const odd = options.find((o) => !o.add_cents && /[+$]|\d[.,]\d\d$/.test(o.name)); need(!odd, `We could not read the price in "${odd?.name}". Write it like this: Extra gravy + 1.50`);
    need(new Set(options.map((o) => o.name.toLowerCase())).size === options.length, 'Two options have the same name.');
    max = Math.min(max, options.length);
    need(Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max >= 1 && min <= max, 'Check how many can be picked.');
    try { await catalog.saveGroup(Number(req.body.id) || 0, { name, min, max }, options, list(req.body.dishes).map(Number).filter(Boolean)); } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw friendly('There is already a list with that name.'); throw e; }
    await repo.audit(req.user.id, 'changed add-ons', name);
  }, 'Add-ons saved.');
  res.redirect(303, '/admin/menu#choices');
}

async function groupRemove(req, res) { await catalog.removeGroup(Number(req.body.id) || 0); await repo.audit(req.user.id, 'deleted add-ons', req.body.id); say(req, 'List deleted. Orders you already have keep their add-ons.'); res.redirect(303, '/admin/menu#choices'); }

/* ---------- stock ---------- */
async function stockPage(req, res) {
  const date = dateOr(req.query.date, sched.addDays(today(), 1));
  const from = today();
  const a = await availability.build({ now: new Date(), from, to: sched.addDays(from, Math.max(14, res.locals.s.horizon_days)) });
  const day = a.day(date) || (await availability.build({ now: new Date(), from: date, to: date })).days[0];
  const rows = await schedule.stockRows(date, date);
  page(res, 'stock', 'Portions', { a, day, products: a.products.filter((p) => p.is_visible), rows });
}
async function stockSave(req, res) {
  const date = dateOr(req.body.date, today());
  for (const [k, v] of Object.entries(req.body)) if (/^limit_\d+$/.test(k)) await schedule.setStock(date, Number(k.slice(6)), v === '' ? null : Math.max(0, Math.min(1000, Math.floor(Number(v)) || 0)));
  await repo.audit(req.user.id, 'changed portions', date);
  say(req, `Portions saved for ${sched.name.short(date)}.`);
  res.redirect(303, `/admin/stock?date=${date}`);
}
async function soldOut(req, res) {
  const date = dateOr(req.body.date, today()); const on = req.body.on === '1';
  await schedule.setSoldOut(date, Number(req.body.product), on ? 1 : 0);
  await repo.audit(req.user.id, on ? 'sold out' : 'back on sale', `${req.body.product} ${date}`);
  say(req, on ? `Sold out for ${sched.name.short(date)}. Customers can no longer order it.` : 'Back on sale.');
  res.redirect(303, `/admin/stock?date=${date}`);
}
async function stockCopy(req, res) {
  const date = dateOr(req.body.date, today());
  const r = await schedule.copyStock(sched.addDays(date, -7), date);
  say(req, r.affectedRows ? `Copied from ${sched.name.short(sched.addDays(date, -7))}.` : 'Nothing was set that day, so there was nothing to copy.', r.affectedRows ? 'good' : 'error');
  res.redirect(303, `/admin/stock?date=${date}`);
}

/* ---------- shopping ---------- */
async function shopping(req, res) {
  const from = dateOr(req.query.from, sched.addDays(today(), 1)); const to = dateOr(req.query.to, from) < from ? from : dateOr(req.query.to, from);
  const [ingredients, recipes, booked, products] = await Promise.all([repo.ingredients(), repo.recipes(), repo.booked(from, to), catalog.products()]);
  const needMap = {};
  for (const b of booked) for (const r of recipes.filter((x) => x.product_id === b.product_id)) needMap[r.ingredient_id] = (needMap[r.ingredient_id] || 0) + Number(r.per_portion) * Number(b.portions);
  page(res, 'shopping', 'Shopping list', { from, to, ingredients: ingredients.map((i) => ({ ...i, need: needMap[i.id] || 0 })), recipes, booked, products: products.filter((p) => p.is_visible), missing: booked.filter((b) => !recipes.some((r) => r.product_id === b.product_id)) });
}
const num = (v) => { if (v === undefined || v === '') return null; const n = Number(v); need(Number.isFinite(n) && n >= 0 && n < 1e6, 'Enter amounts as numbers.'); return n; };
async function ingredientSave(req, res) {
  await attempt(req, async () => { const name = text(req.body.name, 80); need(name && text(req.body.unit, 20), 'Enter a name and a unit, such as lb.'); await repo.saveIngredient({ name, unit: text(req.body.unit, 20), onHand: num(req.body.on_hand), lowAt: num(req.body.low_at) }); }, 'Ingredient saved.');
  res.redirect(303, '/admin/shopping');
}
async function ingredientRemove(req, res) { await repo.removeIngredient(Number(req.body.id)); say(req, 'Ingredient removed.'); res.redirect(303, '/admin/shopping'); }
async function recipeSave(req, res) {
  await attempt(req, async () => { need(Number(req.body.product) && Number(req.body.ingredient), 'Choose a dish and an ingredient.'); await repo.setRecipe(Number(req.body.product), Number(req.body.ingredient), num(req.body.per) || 0); }, 'Recipe saved.');
  res.redirect(303, '/admin/shopping#recipes');
}

/* ---------- catering ---------- */
const cateringList = async (req, res) => page(res, 'catering', 'Catering', { open: await catering.list(true), closed: await catering.list(false) });
async function cateringOne(req, res, next) { const c = await catering.byId(Number(req.params.id)); return c ? page(res, 'catering-one', c.name, { c }) : next('router'); }
async function cateringUpdate(req, res) {
  const id = Number(req.params.id); const b = req.body;
  if (b.action === 'quote') {
    await attempt(req, async () => { const total = money.parse(b.total); const deposit = money.parse(b.deposit); need(total, 'Enter the total like 450.00.'); need(deposit && deposit <= total, 'Enter a deposit that is not more than the total.'); await catering.quote(id, { quoteCents: total, depositCents: deposit, message: String(b.message || '').trim().slice(0, 1000) }); }, 'Quote sent by email.');
  } else if (b.action === 'deposit') { await catering.depositPaid(id, 'by hand'); say(req, 'Deposit marked as paid.'); } else if (['confirmed', 'done', 'declined'].includes(b.action)) { await catering.setStatus(id, b.action); say(req, 'Updated.'); }
  await repo.audit(req.user.id, `catering ${b.action}`, id);
  res.redirect(303, `/admin/catering/${id}`);
}

/* ---------- delivery ---------- */
async function deliveryPage(req, res) {
  const date = dateOr(req.query.date, today()); const driver = req.user.role === 'driver';
  const rows = await orderRepo.list(`slot_date=? AND fulfilment='delivery' AND status IN ('confirmed','cooking','ready','out_for_delivery','completed') ${driver ? 'AND driver_id=?' : ''}`, driver ? [date, req.user.id] : [date], 'ORDER BY slot_start_utc, address_postal, id');
  page(res, 'delivery', 'Delivery', { date, rows, driver, COURIERS, courierReady: couriers.ready(), COURIER_STATUS: couriers.STATUS, drivers: driver ? [] : await repo.drivers(), zones: driver ? [] : await schedule.zones() });
}
async function zoneSave(req, res) {
  await attempt(req, async () => {
    const b = req.body; const fee = money.parse(b.fee); const min = money.parse(b.min); const prefixes = String(b.prefixes || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
    need(text(b.name, 80), 'Name the area.'); need(fee !== null && min !== null, 'Enter the fee and minimum like 5.00.'); need(prefixes.length && prefixes.every((x) => /^[A-Z]\d[A-Z]$/.test(x)), 'Postal codes start with three characters, like M8Z.');
    await schedule.saveZone(Number(b.id) || 0, { name: text(b.name, 80), prefixes: prefixes.join(' '), fee, min, active: b.active ? 1 : 0 });
    await repo.audit(req.user.id, 'changed delivery area', b.name);
  }, 'Delivery area saved.');
  res.redirect(303, '/admin/delivery#areas');
}

/* ---------- customers, discounts, reports ---------- */
const customers = async (req, res) => { const q = text(req.query.q, 60); page(res, 'customers', 'Customers', { q, rows: await customersRepo.search(q) }); };
const discounts = async (req, res) => page(res, 'discounts', 'Discount codes', { rows: await repo.discounts() });
async function discountAdd(req, res) {
  await attempt(req, async () => {
    const b = req.body; const code = text(b.code, 30).toUpperCase().replace(/\s/g, ''); const type = b.type === 'fixed' ? 'fixed' : 'percent';
    need(/^[A-Z0-9-]{3,30}$/.test(code), 'Use 3 or more letters or numbers for the code.');
    const value = type === 'fixed' ? money.parse(b.value) : Number(b.value); need(type === 'fixed' ? value > 0 : Number.isInteger(value) && value > 0 && value <= 100, 'Enter a percent from 1 to 100, or an amount like 5.00.');
    const min = b.min ? money.parse(b.min) : 0; need(min !== null, 'Enter the minimum like 30.00.');
    try { await repo.addDiscount({ code, type, value, min, endsAt: sched.isDate(b.ends) ? sched.toUtc(b.ends, '23:59') : null, maxUses: Number(b.max) > 0 ? Math.floor(Number(b.max)) : null }); } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw friendly('That code already exists.'); throw e; }
    await repo.audit(req.user.id, 'added discount', code);
  }, 'Discount code added.');
  res.redirect(303, '/admin/discounts');
}
async function discountToggle(req, res) { await repo.toggleDiscount(Number(req.body.id)); await repo.audit(req.user.id, 'switched discount', req.body.id); res.redirect(303, '/admin/discounts'); }

const range = (req) => { const to = dateOr(req.query.to, today()); const from = dateOr(req.query.from, sched.addDays(to, -29)); return from <= to ? [from, to] : [to, from]; };
async function reports(req, res) { const [from, to] = range(req); page(res, 'reports', 'Reports', { from, to, ...(await repo.report(from, to)) }); }
const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
async function reportCsv(req, res) {
  const [from, to] = range(req);
  const rows = await orderRepo.list("slot_date BETWEEN ? AND ? AND status IN ('confirmed','cooking','ready','out_for_delivery','completed','cancelled')", [from, to]);
  const d = (c) => (c / 100).toFixed(2);
  const lines = [['Date', 'Window', 'Order', 'Status', 'Method', 'Payment', 'Payment status', 'Items', 'Food', 'Discount', 'Delivery', 'HST', 'Tip', 'Total', 'Refunded', 'Delivered by', 'Courier cost'], ...rows.map((o) => [o.slot_date, `${o.slot_start}-${o.slot_end}`, o.number, orders.LABEL[o.status], o.fulfilment, o.payment_method, o.payment_status, o.items.map((i) => `${i.qty} x ${i.name}${i.size_name ? ` ${i.size_name}` : ''}`).join('; '), d(o.subtotal_cents), d(o.discount_cents), d(o.delivery_cents), d(o.tax_cents), d(o.tip_cents), d(o.total_cents), d(o.refunded_cents), COURIERS[o.courier] || '', o.courier_cents === null ? '' : d(o.courier_cents)])];
  res.type('text/csv').attachment(`mitzies-orders-${from}-to-${to}.csv`).send(`\ufeff${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`);
}

/* ---------- settings ---------- */
async function settingsPage(req, res) {
  const groups = {};
  for (const [name, d] of Object.entries(defaults)) (groups[d.group] = groups[d.group] || []).push({ name, ...d });
  page(res, 'settings', 'Settings', { groups, stored: await settingsRepo.storedNames(), users: await repo.users(), reviews: await repo.reviews(), log: await repo.auditLog(), cardReady: payments.ready(), cardFake: payments.isFake() });
}
async function settingsSave(req, res) {
  const g = String(req.body.group);
  await attempt(req, async () => {
    const changes = [];
    for (const [name, d] of Object.entries(defaults)) {
      if (d.group !== g) continue;
      const raw = req.body[name]; let v;
      if (d.type === 'percent') { v = Math.round(Number(raw) * 100); need(raw !== '' && Number.isInteger(v) && v >= d.min && v <= d.max, `${d.label}: enter a number from ${d.min / 100} to ${d.max / 100}.`); } else
      if (d.type === 'bool') v = raw === '1';
      else if (d.type === 'int') { v = Number(raw); need(Number.isInteger(v) && v >= d.min && v <= d.max, `${d.label}: enter a whole number from ${d.min} to ${d.max}.`); } else v = d.type === 'textarea' ? String(raw || '').trim().slice(0, 5000) : text(raw, 300);
      if (['email', 'owner_email', 'etransfer_email'].includes(name)) need((name === 'etransfer_email' && !v) || isEmail(v), `${d.label}: enter an email address.`);
      if (['instagram', 'tiktok', 'facebook'].includes(name)) need(!v || /^https:\/\//.test(v), `${d.label}: the link must start with https://`);
      changes.push([name, v]);
    }
    const before = res.locals.s;
    for (const [n, v] of changes) await settingsRepo.set(n, v);
    await repo.audit(req.user.id, 'changed settings', changes.filter(([n, v]) => before[n] !== v).map(([n, v]) => `${n}: ${String(v).slice(0, 60)}`).join('; ') || `${g}: confirmed`);
  }, `${g} settings saved.`);
  res.redirect(303, `/admin/settings#${g.toLowerCase()}`);
}
async function userAdd(req, res) {
  await attempt(req, async () => {
    const b = req.body; const email = text(b.email, 190).toLowerCase();
    need(text(b.name, 100) && isEmail(email), 'Enter a name and an email address.'); need(String(b.password || '').length >= 12, 'Use a password of 12 characters or more.'); need(['owner', 'kitchen', 'driver'].includes(b.role), 'Choose a role.');
    try { await repo.addUser({ name: text(b.name, 100), email, role: b.role, hash: await bcrypt.hash(String(b.password), 12) }); } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw friendly('Someone already uses that email.'); throw e; }
    await repo.audit(req.user.id, 'added staff', `${email} ${b.role}`);
  }, 'Staff member added.');
  res.redirect(303, '/admin/settings#staff');
}
async function userToggle(req, res) {
  const id = Number(req.body.id);
  if (id === req.user.id) say(req, 'You cannot switch yourself off.', 'error');
  else { await repo.setUserActive(id, req.body.on === '1' ? 1 : 0); await repo.audit(req.user.id, req.body.on === '1' ? 'staff on' : 'staff off', id); say(req, 'Staff updated.'); }
  res.redirect(303, '/admin/settings#staff');
}
async function passwordChange(req, res) {
  await attempt(req, async () => {
    const me = await repo.userByEmail(req.user.email);
    need(await bcrypt.compare(String(req.body.current || ''), me.password_hash), 'Your current password is not right.'); need(String(req.body.password || '').length >= 12, 'Use a password of 12 characters or more.');
    await repo.setPassword(me.id, await bcrypt.hash(String(req.body.password), 12)); await repo.audit(me.id, 'changed password');
  }, 'Password changed.');
  res.redirect(303, '/admin/settings#staff');
}
async function reviewSave(req, res) {
  if (req.body.id) await repo.toggleReview(Number(req.body.id));
  else await attempt(req, async () => { need(text(req.body.author, 80) && text(req.body.body, 600), 'Enter who said it and what they said.'); await repo.addReview({ author: text(req.body.author, 80), body: text(req.body.body, 600), source: text(req.body.source, 80) }); }, 'Review added. Show it when the customer has agreed.');
  res.redirect(303, '/admin/settings#reviews');
}

module.exports = { loginPage, login, logout, poll, todayPage, cookSheet, ordersPage, loadOrder, orderPage, orderAdvance, orderPaid, orderCancel, orderRefund, refundSent, orderMove, orderDriver, orderCourier, weeklyList, weeklyChange, phoneForm, phoneSave, calendar, dayToggle, dayPage, daySave, hoursSave, menuPage, dishForm, dishSave, dishVisible, groupSave, groupRemove, stockPage, stockSave, soldOut, stockCopy, shopping, ingredientSave, ingredientRemove, recipeSave, cateringList, cateringOne, cateringUpdate, deliveryPage, zoneSave, customers, discounts, discountAdd, discountToggle, reports, reportCsv, settingsPage, settingsSave, userAdd, userToggle, passwordChange, reviewSave };
