'use strict';
/** Every message goes out once. notifications_log.dedupe_key is claimed before sending, so repeats are harmless. */
const path = require('path');
const ejs = require('ejs');
const config = require('../config');
const { query } = require('../repositories/db');
const settingsRepo = require('../repositories/settings');
const mailer = require('./mailer');
const sms = require('./sms');
const sched = require('./scheduling');
const money = require('./money');

async function claim(key, channel, recipient, subject) {
  const r = await query('INSERT IGNORE INTO notifications_log (dedupe_key,channel,recipient,subject,status) VALUES (?,?,?,?,\'sending\')', [key, channel, recipient, subject]);
  if (r.affectedRows) return true;
  return (await query("UPDATE notifications_log SET status='sending', error='', created_at=UTC_TIMESTAMP() WHERE dedupe_key=? AND (status='failed' OR (status='sending' AND created_at < UTC_TIMESTAMP() - INTERVAL 10 MINUTE))", [key])).affectedRows > 0;
}

async function deliver({ key, channel = 'email', to, subject, work }) {
  if (!to || !(await claim(key, channel, to, subject))) return false;
  try {
    await work();
    await query("UPDATE notifications_log SET status='sent' WHERE dedupe_key=?", [key]);
    return true;
  } catch (err) {
    console.error(`Message ${key} failed: ${err.message}`);
    await query("UPDATE notifications_log SET status='failed', error=? WHERE dedupe_key=?", [String(err.message).slice(0, 300), key]);
    return false;
  }
}

async function email(key, to, subject, template, data) {
  const s = await settingsRepo.all();
  const html = await ejs.renderFile(path.join(__dirname, '..', 'views', 'emails', `${template}.ejs`), { subject, s, sched, money, siteUrl: config.siteUrl, ...data });
  const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2: $1').replace(/<\/(p|tr|h1|h2|li)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  return deliver({ key, to, subject, work: () => mailer.send({ to, subject, html, text }) });
}

const when = (o) => `${sched.name.short(o.slot_date)}, ${sched.windowLabel(o.slot_start, o.slot_end)}`;
const CUSTOMER = {
  received: (o) => [`Order ${o.number} received`, 'We have your order. Please send your payment.'],
  confirmed: (o) => [`Order ${o.number} is confirmed for ${when(o)}`, 'Your order is confirmed.'],
  reminder: (o) => [`Tomorrow: your order ${o.number}`, `See you tomorrow, ${sched.windowLabel(o.slot_start, o.slot_end)}.`],
  ready: (o) => [`Order ${o.number} is ready for pickup`, 'Your food is ready.'],
  out_for_delivery: (o) => [`Order ${o.number} is on its way`, 'Your food is on its way.'],
  moved: (o) => [`Order ${o.number} moved to ${when(o)}`, 'Your order has a new time.'],
  cancelled: (o) => [`Order ${o.number} is cancelled`, 'Your order is cancelled.'],
  expired: (o) => [`Order ${o.number} was not paid in time`, 'We did not receive payment in time, so your order was released.'],
  refunded: (o) => [`Refund for order ${o.number}`, 'Your refund is on its way.']
};

/** Message the customer about their order. `suffix` separates repeatable events, such as two part refunds. */
async function customer(type, order, { suffix = '', ...extra } = {}) {
  const [subject, heading] = CUSTOMER[type](order);
  const key = `${type}:${order.id}${suffix ? `:${suffix}` : ''}`;
  await email(key, order.email, subject, 'order', { type, heading, o: order, when: when(order), extra });
  const s = await settingsRepo.all();
  if (s.sms_enabled && sms.ready() && ['confirmed', 'reminder', 'ready', 'out_for_delivery', 'cancelled'].includes(type)) {
    const body = `${s.business_name}: ${subject}. ${config.siteUrl}/order/${order.token}`;
    await deliver({ key: `sms:${key}`, channel: 'sms', to: order.phone, subject, work: () => sms.send({ to: order.phone, body }) });
  }
}
async function owner(key, subject, template, data) {
  const s = await settingsRepo.all();
  return email(key, s.owner_email, subject, template, data);
}
const newOrder = (o) => owner(`owner-new:${o.id}`, `New order ${o.number}: ${when(o)}, ${money.format(o.total_cents)}`, 'owner-order', { o, when: when(o) });

module.exports = { email, customer, owner, newOrder, when };
