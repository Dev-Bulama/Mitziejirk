'use strict';
/**
 * All date, window and lead-time rules. Pure functions: no database, no clock.
 * Dates are 'YYYY-MM-DD' and times 'HH:MM' in the kitchen's timezone. Instants are JS Dates (UTC).
 */
const ZONE = 'America/Toronto';
const HOUR = 3600000;

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

function local(instant) {
  const p = {};
  for (const { type, value } of partsFmt.formatToParts(instant)) p[type] = value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, second: p.second };
}

function offsetMs(instant) {
  const l = local(instant);
  return Date.parse(`${l.date}T${l.time}:${l.second}Z`) - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Kitchen wall-clock time to a UTC instant, correct on both daylight saving changes. */
function toUtc(date, time) {
  const naive = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(naive)) throw new TypeError(`Bad date or time: ${date} ${time}`);
  const guess = new Date(naive - offsetMs(new Date(naive)));
  return new Date(naive - offsetMs(guess));
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
const today = (now) => local(now).date;
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * What the kitchen does on a date: weekly hours, then any one-off override.
 * hours: [{weekday, is_open, opens, closes, pickup, delivery}], overrides: {date: {...}}
 */
function dayRules(date, { hours, overrides = {} }) {
  const base = hours.find((h) => h.weekday === weekday(date));
  const o = overrides[date];
  const pick = (k) => (o && o[k] !== null && o[k] !== undefined ? o[k] : base && base[k]);
  const closed = o ? Boolean(o.is_closed) : !(base && base.is_open);
  const opens = pick('opens');
  const closes = pick('closes');
  return {
    date,
    open: !closed && Boolean(opens && closes),
    opens, closes,
    pickup: Boolean(pick('pickup')),
    delivery: Boolean(pick('delivery')),
    note: (o && o.note) || ''
  };
}

/** Time windows that finish by closing time. */
function windowsFor(rules, windowMinutes) {
  if (!rules.open) return [];
  const out = [];
  for (let m = mins(rules.opens); m + windowMinutes <= mins(rules.closes); m += windowMinutes) {
    const start = clock(m);
    const end = clock(m + windowMinutes);
    out.push({ start, end, startUtc: toUtc(rules.date, start), endUtc: toUtc(rules.date, end) });
  }
  return out;
}

const hasLeadTime = (startUtc, now, leadHours) => startUtc.getTime() - now.getTime() >= leadHours * HOUR;

/** Dish state for a date. `left` is null when it does not apply. */
function dishState({ limit, used, cooked, soldOut, lowAt }) {
  if (!cooked) return { state: 'not_cooked', left: 0 };
  const left = Math.max(0, limit - used);
  if (soldOut || left === 0) return { state: 'sold_out', left: 0 };
  return { state: left <= lowAt ? 'low' : 'available', left };
}

/** Status of one day in the Day Strip. */
function dayStatus({ rules, windows, dishes }) {
  if (!rules.open) return 'closed';
  const inTime = windows.filter((w) => w.inTime);
  if (!inTime.length) return 'too_late';
  const cooked = dishes.filter((d) => d.state !== 'not_cooked');
  if (inTime.every((w) => w.left <= 0) || !cooked.some((d) => d.state !== 'sold_out')) return 'full';
  const max = inTime.reduce((s, w) => s + w.max, 0);
  const left = inTime.reduce((s, w) => s + Math.max(0, w.left), 0);
  const gone = cooked.filter((d) => d.state === 'sold_out').length;
  if (left <= max * 0.4 || gone >= cooked.length / 2) return 'filling';
  return rules.delivery ? 'open' : 'pickup_only';
}

const STATUS_LABEL = {
  open: 'Open', filling: 'Filling up', full: 'Full', pickup_only: 'Pickup only',
  closed: 'Closed', too_late: 'Ordering closed'
};
const canOrder = (status) => ['open', 'filling', 'pickup_only'].includes(status);

/** Final check of a chosen slot. Returns null when fine, or {code, message}. */
function slotProblem({ day, start, method, now, leadHours }) {
  const fail = (code, message) => ({ code, message });
  if (!day) return fail('date', 'That day is not open for booking. Please choose another day.');
  if (!day.rules.open) return fail('closed', 'The kitchen is closed that day. Please choose another day.');
  const w = day.windows.find((x) => x.start === start);
  if (!w) return fail('window', 'Please choose a time window.');
  if (!hasLeadTime(w.startUtc, now, leadHours)) {
    return fail('lead', `We need at least ${leadHours} hours to cook your order. Please choose a later time.`);
  }
  if (method !== 'pickup' && method !== 'delivery') return fail('method', 'Please choose pickup or delivery.');
  if (!day.rules[method]) {
    return fail('method', method === 'delivery'
      ? 'We do not deliver that day. Choose pickup, or pick another day.'
      : 'Pickup is not available that day. Please pick another day.');
  }
  if (w.left <= 0) return fail('window_full', 'That time window is full. Please choose another time.');
  return null;
}

/* ---------- wording ---------- */
const fmt = (opts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', ...opts });
const F = {
  weekday: fmt({ weekday: 'long' }), short: fmt({ weekday: 'short' }), month: fmt({ month: 'short' }),
  monthLong: fmt({ month: 'long' })
};
const asDate = (d) => new Date(`${d}T12:00:00Z`);
const name = {
  weekday: (d) => F.weekday.format(asDate(d)),
  weekdayShort: (d) => F.short.format(asDate(d)).replace('.', ''),
  month: (d) => F.month.format(asDate(d)).replace('.', ''),
  dayNumber: (d) => Number(d.slice(8)),
  full: (d) => `${F.weekday.format(asDate(d))} ${Number(d.slice(8))} ${F.monthLong.format(asDate(d))}`,
  short: (d) => `${F.weekday.format(asDate(d))} ${Number(d.slice(8))} ${F.month.format(asDate(d)).replace('.', '')}`
};
function timeLabel(t, withPeriod = true) {
  const m = mins(t);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''}${withPeriod ? (h < 12 ? 'am' : 'pm') : ''}`;
}
/** "1-2pm", or "11am-12pm" across noon. */
function windowLabel(start, end) {
  const same = (mins(start) < 720) === (mins(end) < 720);
  return `${timeLabel(start, !same)}-${timeLabel(end)}`;
}

module.exports = {
  ZONE, local, toUtc, isDate, isTime, addDays, weekday, today, mins, clock, dayRules, windowsFor,
  hasLeadTime, dishState, dayStatus, STATUS_LABEL, canOrder, slotProblem, name, timeLabel, windowLabel
};
