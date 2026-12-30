'use strict';
/** Scheduled jobs. Every one is safe to run twice, or late. */
const { query } = require('../repositories/db');
const orderRepo = require('../repositories/orders');
const settingsRepo = require('../repositories/settings');
const orders = require('./orders');
const notify = require('./notify');
const sched = require('./scheduling');
const weekly = require('./weekly');
const couriers = require('./couriers');

async function expireHolds(now = new Date()) {
  const n = await orders.expireHolds(now);
  await query('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
  await query('DELETE FROM login_links WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 1 DAY');
  await followCouriers();
  return `${n} unpaid orders released`;
}
/** Move orders along as Uber collects and delivers them. */
async function followCouriers() {
  if (!couriers.ready()) return;
  for (const o of await orderRepo.list("courier_ref<>'' AND status IN ('cooking','out_for_delivery') AND courier_status<>'returned'", [])) {
    try {
      const goal = await couriers.refresh(o);
      if (goal && o.status === 'cooking') await orders.advance(o.id, 'cooking', null);
      if (goal === 'completed') await orders.advance(o.id, 'out_for_delivery', null);
    } catch (err) { console.error(`Courier for ${o.number}: ${err.message}`); }
  }
}
/** From 10am, place weekly orders that are due and remind everyone whose order is tomorrow. */
async function reminders(now = new Date()) {
  const l = sched.local(now);
  if (Number(l.time.slice(0, 2)) < 10) return 'Too early';
  const due = await weekly.run(now);
  const list = await orderRepo.list("slot_date=? AND status='confirmed'", [sched.addDays(l.date, 1)]);
  for (const o of list) await notify.customer('reminder', o, { suffix: o.slot_date });
  return `${list.length} reminders checked. ${due}`;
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
