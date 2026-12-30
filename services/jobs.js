'use strict';
/** Scheduled jobs. Every one is safe to run twice, or late. */
const { query } = require('../repositories/db');
const orderRepo = require('../repositories/orders');
const settingsRepo = require('../repositories/settings');
const orders = require('./orders');
const notify = require('./notify');
const sched = require('./scheduling');

async function expireHolds(now = new Date()) {
  const n = await orders.expireHolds(now);
  await query('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
  await query('DELETE FROM login_links WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 1 DAY');
  return `${n} unpaid orders released`;
}
/** From 10am, remind everyone whose order is tomorrow. */
async function reminders(now = new Date()) {
  const l = sched.local(now);
  if (Number(l.time.slice(0, 2)) < 10) return 'Too early';
  const list = await orderRepo.list("slot_date=? AND status='confirmed'", [sched.addDays(l.date, 1)]);
  for (const o of list) await notify.customer('reminder', o, { suffix: o.slot_date });
  return `${list.length} reminders checked`;
}
/** Once the set hour has passed, email tomorrow's cook sheet to the owner. */
async function cookSheet(now = new Date()) {
  const s = await settingsRepo.all();
  const l = sched.local(now);
  if (Number(l.time.slice(0, 2)) < s.cook_sheet_hour) return 'Too early';
  const date = sched.addDays(l.date, 1);
  const sheet = await orderRepo.cookSheet(date);
  if (!sheet.orders) return 'No orders tomorrow';
  await notify.owner(`cook-sheet:${date}`, `Cook sheet for ${sched.name.short(date)}: ${sheet.plates} plates`, 'cook-sheet', { sheet });
  return `Cook sheet for ${date} checked`;
}
module.exports = { 'expire-holds': expireHolds, reminders, 'cook-sheet': cookSheet };
