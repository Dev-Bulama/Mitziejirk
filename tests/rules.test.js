'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../services/scheduling');
const { totals, discountProblem } = require('../services/pricing');
const money = require('../services/money');
const postal = require('../services/postal');

const hours = [[0, 0, null, null, 0, 0], ...[1, 2, 3, 4, 5].map((d) => [d, 1, '12:00', '19:00', 1, 1]), [6, 1, '13:00', '17:00', 1, 0]]
  .map(([weekday, is_open, opens, closes, pickup, delivery]) => ({ weekday, is_open, opens, closes, pickup, delivery }));
const day = (date, now, left = 8) => {
  const rules = s.dayRules(date, { hours });
  return { date, rules, windows: s.windowsFor(rules, 60).map((w) => ({ ...w, left, max: 8, inTime: s.hasLeadTime(w.startUtc, now, 24) })) };
};
const problem = (date, start, method, now) => s.slotProblem({ day: day(date, now), start, method, now, leadHours: 24 });

test('23h59m ahead is refused, 24h is accepted', () => {
  const start = s.toUtc('2027-01-08', '13:00');
  assert.equal(problem('2027-01-08', '13:00', 'pickup', new Date(start - 24 * 3600000 + 60000)).code, 'lead');
  assert.equal(problem('2027-01-08', '13:00', 'pickup', new Date(start - 24 * 3600000)), null);
});
test('Saturday delivery and any Sunday order are refused', () => {
  const now = new Date('2027-01-05T12:00:00Z');
  assert.equal(problem('2027-01-09', '13:00', 'delivery', now).code, 'method');
  assert.equal(problem('2027-01-09', '13:00', 'pickup', now), null);
  for (const m of ['pickup', 'delivery']) assert.equal(problem('2027-01-10', '13:00', m, now).code, 'closed');
});
test('windows stay inside opening hours', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  assert.equal(day('2027-01-08', now).windows.length, 7);
  assert.deepEqual(day('2027-01-09', now).windows.map((w) => w.start), ['13:00', '14:00', '15:00', '16:00']);
});
test('daylight saving: noon stays noon on both changes', () => {
  assert.equal(s.toUtc('2027-03-13', '12:00').toISOString(), '2027-03-13T17:00:00.000Z'); // EST
  assert.equal(s.toUtc('2027-03-14', '12:00').toISOString(), '2027-03-14T16:00:00.000Z'); // EDT, first day
  assert.equal(s.toUtc('2027-11-06', '12:00').toISOString(), '2027-11-06T16:00:00.000Z');
  assert.equal(s.toUtc('2027-11-07', '12:00').toISOString(), '2027-11-07T17:00:00.000Z');
  for (const d of ['2027-03-14', '2027-11-07']) assert.deepEqual([s.local(s.toUtc(d, '18:00')).date, s.local(s.toUtc(d, '18:00')).time], [d, '18:00']);
  assert.equal(s.addDays('2027-03-13', 2), '2027-03-15');
  assert.equal(s.addDays('2027-11-06', 2), '2027-11-08');
  assert.equal(s.today(new Date('2027-03-15T03:30:00Z')), '2027-03-14');
});
test('24 hours means 24 real hours across a clock change', () => {
  const start = s.toUtc('2027-03-15', '12:00'); // Monday after the spring change
  assert.equal(s.hasLeadTime(start, s.toUtc('2027-03-14', '12:00'), 24), true);
  assert.equal(s.hasLeadTime(s.toUtc('2027-03-14', '12:00'), s.toUtc('2027-03-13', '12:00'), 24), false); // only 23 hours
});
test('one-off closing and special hours', () => {
  assert.equal(s.dayRules('2027-01-08', { hours, overrides: { '2027-01-08': { is_closed: 1 } } }).open, false);
  const sunday = s.dayRules('2027-01-10', { hours, overrides: { '2027-01-10': { is_closed: 0, opens: '14:00', closes: '16:00', pickup: 1, delivery: 0 } } });
  assert.equal(s.windowsFor(sunday, 60).length, 2);
});
test('day and dish states', () => {
  const st = (o) => s.dishState({ limit: 20, used: 0, cooked: true, soldOut: false, lowAt: 5, ...o });
  assert.deepEqual([st({}).state, st({ used: 15 }).state, st({ used: 20 }).state, st({ cooked: false }).state, st({ soldOut: true }).state], ['available', 'low', 'sold_out', 'not_cooked', 'sold_out']);
  const now = new Date('2027-01-05T12:00:00Z');
  const status = (d, dishes = [{ state: 'available' }], left = 8) => s.dayStatus({ ...day(d, now, left), dishes });
  assert.deepEqual([status('2027-01-08'), status('2027-01-09'), status('2027-01-10'), status('2027-01-08', undefined, 2), status('2027-01-08', undefined, 0), status('2027-01-08', [{ state: 'sold_out' }]), status('2027-01-05')],
    ['open', 'pickup_only', 'closed', 'filling', 'full', 'full', 'too_late']);
});
test('time wording', () => {
  assert.equal(s.windowLabel('13:00', '14:00'), '1-2pm');
  assert.equal(s.windowLabel('11:00', '12:00'), '11am-12pm');
});
test('totals are exact to the cent', () => {
  const lines = [{ unitCents: 2549, qty: 1 }, { unitCents: 1499, qty: 2 }];
  const t = totals({ lines, deliveryCents: 500, discount: { type: 'percent', value: 10 }, tipCents: 600, taxBasisPoints: 1300 });
  // 55.47 - 5.55 + 5.00 = 54.92; HST 7.1396 -> 7.14; + 6.00 tip = 68.06
  assert.deepEqual([t.subtotal, t.discount, t.delivery, t.tax, t.tip, t.total], [5547, 555, 500, 714, 600, 6806]);
  assert.equal(totals({ lines, discount: { type: 'fixed', value: 99999 }, taxBasisPoints: 1300 }).total, 0);
  const inc = totals({ lines: [{ unitCents: 1130, qty: 1 }], taxBasisPoints: 1300, taxIncluded: true });
  assert.deepEqual([inc.tax, inc.total], [130, 1130]);
});
test('discount rules', () => {
  const c = { is_active: 1, min_subtotal_cents: 3000, max_uses: 2, uses: 0, starts_at: null, ends_at: new Date('2027-01-01') };
  const now = new Date('2026-12-01');
  assert.equal(discountProblem(c, 3000, now), null);
  assert.match(discountProblem(c, 2999, now), /\$30\.00/);
  assert.match(discountProblem({ ...c, uses: 2 }, 3000, now), /fully used/);
  assert.match(discountProblem(c, 3000, new Date('2027-02-01')), /expired/);
  assert.match(discountProblem(null, 3000, now), /not valid/);
});
test('money and postal codes', () => {
  assert.deepEqual([money.parse('14.99'), money.parse('$1,200'), money.parse('5.5'), money.parse('-3'), money.parse('abc')], [1499, 120000, 550, null, null]);
  assert.equal(postal.normalise('m8z2r7'), 'M8Z 2R7');
  assert.equal(postal.normalise('90210'), null);
  const zones = [{ is_active: 1, prefixes: 'M8V M8Z', name: 'a' }, { is_active: 0, prefixes: 'M9A', name: 'b' }];
  assert.equal(postal.zoneFor('M8Z 2R7', zones).name, 'a');
  assert.equal(postal.zoneFor('M9A 1A1', zones), null);
});
