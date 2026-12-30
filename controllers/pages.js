'use strict';
const crypto = require('crypto');
const config = require('../config');
const sched = require('../services/scheduling');
const postal = require('../services/postal');
const payments = require('../services/payments');
const catering = require('../services/catering');
const notify = require('../services/notify');
const customers = require('../repositories/customers');
const orderRepo = require('../repositories/orders');
const { text, list, isEmail, isPhone } = require('./shop');
const { flash, save } = require('../middleware/shop');
const { redirects } = require('../config/redirects');

const T = (t) => `${t} | Mitzie's Jerk Kitchen`;
const simple = (view, title, description, extra = {}) => (req, res) => res.page(`pages/${view}`, { title: T(title), description, ...extra });

const story = simple('story', 'Our story', "About Mitzie's Jerk Kitchen, a Jamaican kitchen in Etobicoke that cooks to order.");
const gallery = simple('gallery', 'Gallery', "Photos of the food at Mitzie's Jerk Kitchen.");
const faq = simple('faq', 'Questions', 'How ordering ahead, pickup, delivery, payment and cancelling work.', { schema: 'faq' });

function delivery(req, res) {
  const typed = text(req.query.postal, 10);
  const code = postal.normalise(typed);
  res.page('pages/delivery', { title: T('Delivery and pickup'), description: 'Check your postal code, see delivery fees, opening hours and where to pick up.', typed, code, zone: code ? postal.zoneFor(code, res.locals.zones) : null });
}

/* ---------- contact ---------- */
const contactPage = (req, res, data = {}) => res.page('pages/contact', { title: T('Contact'), description: 'Call, email or visit the kitchen at 20 Lockport Ave, Etobicoke.', values: {}, errors: {}, sent: req.query.sent === '1', ...data });
async function contact(req, res) {
  const v = { name: text(req.body.name, 100), email: text(req.body.email, 190), message: String(req.body.message || '').trim().slice(0, 2000) };
  const errors = {};
  if (!v.name) errors.name = 'Enter your name.';
  if (!isEmail(v.email)) errors.email = 'Enter an email address like name@example.com.';
  if (v.message.length < 5) errors.message = 'Write a short message.';
  if (Object.keys(errors).length) { res.status(422); return contactPage(req, res, { values: v, errors }); }
  if (!req.body.website) await notify.owner(`contact:${crypto.randomUUID()}`, `Website message from ${v.name}`, 'plain', { heading: `Message from ${v.name}`, paragraphs: [v.message, `Reply to: ${v.email}`] });
  return res.redirect(303, '/contact?sent=1');
}

/* ---------- catering ---------- */
const EVENTS = ['Birthday', 'Wedding or engagement', 'Office or school', 'Church or community', 'Funeral or repast', 'Family gathering', 'Something else'];
const BUDGETS = ['Not sure yet', 'Under $250', '$250 to $500', '$500 to $1,000', 'Over $1,000'];
const cateringPage = (req, res, data = {}) => {
  const min = sched.local(new Date(Date.now() + res.locals.s.catering_lead_hours * 3600000)).date;
  res.page('pages/catering', { title: T('Catering'), description: 'Jamaican food for parties, offices and family events in Etobicoke and Toronto. Tell us the date and how many people.', events: EVENTS, budgets: BUDGETS, minDate: sched.addDays(min, 1), values: {}, errors: {}, ...data });
};
async function cateringSend(req, res) {
  const b = req.body;
  const v = { name: text(b.name, 100), email: text(b.email, 190).toLowerCase(), phone: text(b.phone, 30), event_type: EVENTS.includes(b.event_type) ? b.event_type : '', event_date: text(b.event_date, 10), event_time: sched.isTime(b.event_time) ? b.event_time : '', guests: Number(b.guests), dishes: list(b.dishes).map((d) => text(d, 60)).join(', ').slice(0, 500), budget: BUDGETS.includes(b.budget) ? b.budget : '', fulfilment: b.fulfilment === 'delivery' ? 'delivery' : 'pickup', postal_code: postal.normalise(b.postal_code) || '', notes: text(b.notes, 1000) };
  const errors = {};
  if (!v.name) errors.name = 'Enter your name.';
  if (!isEmail(v.email)) errors.email = 'Enter an email address like name@example.com.';
  if (!isPhone(v.phone)) errors.phone = 'Enter a phone number with the area code.';
  if (!v.event_type) errors.event_type = 'Choose the type of event.';
  const lead = res.locals.s.catering_lead_hours;
  if (!sched.isDate(v.event_date)) errors.event_date = 'Choose the date of your event.';
  else if (!sched.hasLeadTime(sched.toUtc(v.event_date, v.event_time || '00:00'), new Date(), lead)) errors.event_date = `We need at least ${lead} hours for catering. Choose a later date, or call us.`;
  if (!Number.isInteger(v.guests) || v.guests < 1 || v.guests > 5000) errors.guests = 'Enter how many people are coming.';
  if (v.fulfilment === 'delivery' && !v.postal_code) errors.postal_code = 'Enter the postal code for delivery, like M8Z 2R7.';
  if (Object.keys(errors).length) { res.status(422); return cateringPage(req, res, { values: { ...b, ...v }, errors }); }
  const token = await catering.create(v);
  return res.redirect(303, `/catering/${token}`);
}
async function cateringStatus(req, res, next) {
  const c = /^[a-f0-9]{40}$/.test(req.params.token) ? await catering.byToken(req.params.token) : null;
  if (!c) return next();
  return res.page('pages/catering-status', { title: T('Your catering request'), noindex: true, c, cardReady: payments.ready() });
}
async function cateringDeposit(req, res, next) {
  const c = /^[a-f0-9]{40}$/.test(req.params.token) ? await catering.byToken(req.params.token) : null;
  if (!c || c.status !== 'quoted' || !c.deposit_cents || !payments.ready()) return next();
  return res.redirect(303, await catering.startDeposit(c));
}

/* ---------- account ---------- */
async function account(req, res) {
  if (!req.session.customer) return res.page('account/sign-in', { title: T('Your account'), noindex: true, sent: req.query.sent === '1', error: null });
  const me = await customers.byId(req.session.customer.id);
  if (!me) { delete req.session.customer; return res.redirect('/account'); }
  const weekly = await require('../services/weekly').list("customer_id=? AND status<>'stopped'", [me.id]);
  const [past, addresses] = await Promise.all([orderRepo.list("customer_id=? AND status<>'expired'", [me.id], 'ORDER BY created_at DESC LIMIT 30'), customers.addresses(me.id)]);
  return res.page('account/index', { title: T('Your account'), noindex: true, me, past, weekly, addresses, LABEL: require('../services/orders').LABEL });
}
async function accountLink(req, res) {
  const email = text(req.body.email, 190).toLowerCase();
  if (!isEmail(email)) return res.status(422).page('account/sign-in', { title: T('Your account'), noindex: true, sent: false, error: 'Enter an email address like name@example.com.' });
  const token = await customers.createLoginLink(email, new Date());
  await notify.email(`login:${token.slice(0, 40)}`, email, 'Your sign-in link', 'plain', { heading: 'Sign in to your account', paragraphs: ['This link works once, for 30 minutes. If you did not ask for it, you can ignore this email.'], button: ['Sign in', `${config.siteUrl}/account/open?token=${token}`] });
  return res.redirect(303, '/account?sent=1');
}
/** A button, not an automatic sign-in, so email scanners cannot use the link up first. */
const accountOpen = (req, res) => res.page('account/open', { title: T('Sign in'), noindex: true, token: text(req.query.token, 64) });
async function accountEnter(req, res, next) {
  const email = await customers.useLoginLink(text(req.body.token, 64), new Date());
  if (!email) return res.status(410).page('account/sign-in', { title: T('Your account'), noindex: true, sent: false, error: 'That link has expired or was already used. Ask for a new one.' });
  const me = await customers.upsert({ name: '', email });
  const { cart } = req.session;
  return req.session.regenerate((err) => {
    if (err) return next(err);
    if (cart) req.session.cart = cart;
    req.session.customer = { id: me.id, email: me.email, name: me.name };
    return res.redirect(303, '/account');
  });
}
const accountLeave = (req, res) => { delete req.session.customer; res.redirect(303, '/'); };
async function removeAddress(req, res) { if (req.session.customer) await customers.removeAddress(req.session.customer.id, Number(req.body.id)); res.redirect(303, '/account'); }
async function reorder(req, res) {
  const o = req.session.customer && await orderRepo.get('id=? AND customer_id=?', [Number(req.body.id), req.session.customer.id]);
  if (!o) return res.redirect(303, '/account');
  const cart = require('../services/cart');
  const missed = [];
  for (const i of o.items) {
    const p = res.locals.menu.find((x) => x.id === i.product_id);
    const size = p && (p.sizes.find((s) => s.id === i.size_id) || (p.sizes.length === 1 && p.sizes[0]));
    const error = p && size ? cart.add(req.shop.raw, p, { productId: p.id, sizeId: size.id, spice: i.spice, options: i.options.map((x) => x.option_id), qty: i.qty, notes: i.notes }) : 'gone';
    if (error) missed.push(i.name);
  }
  save(req);
  flash(req, missed.length ? 'error' : 'info', missed.length ? `These have changed, so please add them again: ${missed.join(', ')}.` : `We copied order ${o.number}. Check the day and time.`);
  return res.redirect(303, '/cart');
}
async function unsubscribe(req, res) {
  const token = text(req.params.token, 32);
  const done = req.method === 'POST' ? await customers.unsubscribe(token) : false;
  if (req.method === 'POST' && req.get('list-unsubscribe')) return res.sendStatus(200);
  return res.page('pages/unsubscribe', { title: T('Unsubscribe'), noindex: true, token, done });
}

/* ---------- legal and SEO ---------- */
const LEGAL = { privacy: 'Privacy', terms: 'Terms of sale', refunds: 'Refunds and cancellations', allergens: 'Allergens', accessibility: 'Accessibility', cookies: 'Cookies' };
const legal = (slug) => (req, res) => res.page(`pages/legal/${slug}`, { title: T(LEGAL[slug]), description: `${LEGAL[slug]} at Mitzie's Jerk Kitchen.`, heading: LEGAL[slug], legalSlug: slug });

const STATIC = ['/', '/menu', '/catering', '/our-story', '/gallery', '/delivery', '/faq', '/contact', ...Object.keys(LEGAL).map((k) => `/${k}`)];
function sitemap(req, res) {
  const urls = [...STATIC, ...res.locals.menu.map((p) => `/menu/${p.slug}`)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${config.siteUrl}${u}</loc></url>`).join('')}</urlset>`);
}
const robots = (req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /cart\nDisallow: /checkout\nDisallow: /order/\nDisallow: /weekly/\nDisallow: /account\nDisallow: /catering/\nSitemap: ${config.siteUrl}/sitemap.xml\n`);
function oldFood(req, res) {
  const slug = redirects[req.params.slug] || req.params.slug;
  res.redirect(301, res.locals.menu.some((p) => p.slug === slug) ? `/menu/${slug}` : '/menu');
}

module.exports = { story, gallery, faq, delivery, contactPage, contact, cateringPage, cateringSend, cateringStatus, cateringDeposit, account, accountLink, accountOpen, accountEnter, accountLeave, removeAddress, reorder, unsubscribe, LEGAL, legal, sitemap, robots, oldFood };
