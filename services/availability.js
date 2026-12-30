'use strict';
/** Joins the pure scheduling rules to live data: what can be booked, and how much is left. */
const sched = require('./scheduling');
const repo = require('../repositories/schedule');
const catalog = require('../repositories/catalog');
const settingsRepo = require('../repositories/settings');

/** Build days between two dates. `exclude` ignores one order (used when moving it). */
async function build({ now, from, to, exclude = 0, conn, settings, products }) {
  settings = settings || await settingsRepo.all(conn);
  products = products || await catalog.products({}, conn);
  // One connection inside a transaction, otherwise in parallel.
  const jobs = [
    () => repo.hours(conn), () => repo.overrides(from, to, conn), () => repo.windowLimits(from, to, conn),
    () => repo.stockRows(from, to, conn), () => repo.dishUse(from, to, now, { exclude }, conn), () => repo.windowUse(from, to, now, { exclude }, conn)
  ];
  const results = [];
  if (conn) for (const job of jobs) results.push(await job());
  else results.push(...await Promise.all(jobs.map((j) => j())));
  const [hours, overrides, limits, stock, dishUse, windowUse] = results;
  const index = (rows, key, value) => new Map(rows.map((r) => [`${r.date}|${r[key]}`, value(r)]));
  const limitBy = index(limits, 'start', (r) => r.max_orders);
  const stockBy = index(stock, 'product_id', (r) => r);
  const usedBy = index(dishUse, 'product_id', (r) => Number(r.used));
  const takenBy = index(windowUse, 'start', (r) => Number(r.used));

  const days = [];
  for (let date = from; date <= to; date = sched.addDays(date, 1)) {
    const rules = sched.dayRules(date, { hours, overrides });
    const windows = sched.windowsFor(rules, settings.window_minutes).map((w) => {
      const max = limitBy.get(`${date}|${w.start}`) ?? settings.max_orders_per_window;
      return { ...w, max, left: Math.max(0, max - (takenBy.get(`${date}|${w.start}`) || 0)), inTime: sched.hasLeadTime(w.startUtc, now, settings.lead_hours), label: sched.windowLabel(w.start, w.end) };
    });
    const dishes = {};
    for (const p of products) {
      const s = stockBy.get(`${date}|${p.id}`);
      const limit = (s && s.limit_portions) ?? p.daily_limit ?? settings.default_portions;
      const used = usedBy.get(`${date}|${p.id}`) || 0;
      dishes[p.id] = { limit, used, soldOut: Boolean(s && s.sold_out), ...sched.dishState({ limit, used, cooked: p.days.includes(sched.weekday(date)), soldOut: Boolean(s && s.sold_out), lowAt: settings.low_stock_at }) };
    }
    // A pack can only be sold while every dish inside it can.
    for (const p of products) {
      const d = dishes[p.id];
      if (!p.parts.length || d.state === 'not_cooked') continue;
      const inside = p.parts.map((x) => ({ d: dishes[x.productId], n: x.portions }));
      const left = Math.min(d.left, ...inside.map((x) => Math.floor(x.d.left / x.n)));
      Object.assign(d, sched.dishState({ limit: left, used: 0, cooked: inside.every((x) => x.d.state !== 'not_cooked'), soldOut: false, lowAt: settings.low_stock_at }));
    }
    const status = sched.dayStatus({ rules, windows, dishes: products.filter((p) => p.is_visible && p.price_cents !== null).map((p) => dishes[p.id]) });
    days.push({ date, rules, windows, dishes, status, statusLabel: sched.STATUS_LABEL[status], orderable: sched.canOrder(status) });
  }
  return { now, settings, products, hours, days, day: (d) => days.find((x) => x.date === d) || null };
}

/** The customer's view: today through the booking horizon. */
async function storefront(now = new Date()) {
  const settings = await settingsRepo.all();
  const today = sched.today(now);
  const a = await build({ now, from: today, to: sched.addDays(today, settings.horizon_days), settings });
  if (a.days[0] && !a.days[0].orderable) a.days.shift(); // today is only shown when it can be booked
  a.first = a.days.find((d) => d.orderable) || null;
  return a;
}

/** Closest date a dish can be ordered: later than `date` first, then any earlier one. */
function nextFor(a, productId, date, portions = 1) {
  const fits = (d) => d.orderable && d.date !== date && d.dishes[productId] && d.dishes[productId].left >= portions;
  return a.days.find((d) => d.date > date && fits(d)) || a.days.find(fits) || null;
}

module.exports = { build, storefront, nextFor };
