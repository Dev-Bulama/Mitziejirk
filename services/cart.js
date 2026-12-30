'use strict';
/** The cart lives in the session as ids and choices only. Names, prices and stock are looked up every time. */
const crypto = require('crypto');
const sched = require('./scheduling');
const pricing = require('./pricing');
const money = require('./money');
const postal = require('./postal');
const { nextFor } = require('./availability');
const { portionsUsed } = require('./stock');

const MAX_QTY = 20;
const MAX_LINES = 30;
const empty = () => ({ date: null, start: null, method: 'pickup', postal: '', code: '', tip: '0', items: [] });
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
const list = (v) => (v === undefined || v === null || v === '' ? [] : [].concat(v));

/** Turn chosen ids into a priced line. Returns {line} or {error}. */
function buildLine(product, raw) {
  if (!product || !product.is_visible || product.price_cents === null) return { error: 'That dish is no longer on the menu.' };
  const size = product.sizes.length > 1 ? product.sizes.find((s) => s.id === Number(raw.sizeId)) : product.sizes[0];
  if (!size) return { error: 'Please choose a size.' };
  const spice = product.has_spice ? String(raw.spice || '') : '';
  if (product.has_spice && !['mild', 'spicy'].includes(spice)) return { error: 'Please choose mild or spicy.' };
  const wanted = [...new Set(list(raw.options).map(Number))];
  const options = [];
  for (const g of product.groups) {
    const picked = g.options.filter((o) => wanted.includes(o.id));
    if (picked.length < g.min_select || picked.length > g.max_select) {
      return { error: g.min_select === g.max_select ? `${g.name}: pick ${g.min_select}.` : `${g.name}: pick ${g.min_select} to ${g.max_select}.` };
    }
    options.push(...picked.map((o) => ({ id: o.id, group: g.name, name: o.name, addCents: o.add_cents })));
  }
  const qty = Number(raw.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return { error: `Please choose a quantity from 1 to ${MAX_QTY}.` };
  return { line: {
    id: raw.id, product, productId: product.id, sizeId: size.id, sizeName: product.sizes.length > 1 ? size.name : '', spice, options, qty,
    notes: text(raw.notes, 200), unitCents: product.price_cents + size.add_cents + options.reduce((s, o) => s + o.addCents, 0), portions: size.portions * qty,
    name: product.name, parts: product.parts.map((p) => ({ ...p, portions: p.portions * size.portions * qty }))
  } };
}

function add(cart, product, raw) {
  const { line, error } = buildLine(product, raw);
  if (error) return error;
  const optionIds = line.options.map((o) => o.id);
  const same = cart.items.find((i) => i.productId === line.productId && i.sizeId === line.sizeId && i.spice === line.spice && i.notes === line.notes && String(i.options) === String(optionIds));
  if (same) same.qty = Math.min(MAX_QTY, same.qty + line.qty);
  else {
    if (cart.items.length >= MAX_LINES) return 'Your order is full. For a large group, please send a catering request.';
    cart.items.push({ id: crypto.randomBytes(6).toString('hex'), productId: line.productId, sizeId: line.sizeId, spice: line.spice, options: optionIds, qty: line.qty, notes: line.notes });
  }
  return null;
}

/** Tip choice ("0", "10", "15", "20" percent, or "custom:12.50") to cents. */
function tipCents(choice, afterDiscount, settings) {
  if (!settings.tips_enabled) return 0;
  const s = String(choice || '0');
  if (s.startsWith('custom:')) return Math.min(money.parse(s.slice(7)) || 0, 50000);
  return ['10', '15', '20'].includes(s) ? money.percent(afterDiscount, Number(s) * 100) : 0;
}

/** Everything a page needs to show the cart, rechecked against live stock. */
function view(cart, avail, zones, discount = null) {
  const day = cart.date ? avail.day(cart.date) : null;
  const lines = [];
  const gone = [];
  for (const item of cart.items) {
    const product = avail.products.find((p) => p.id === item.productId);
    const { line, error } = buildLine(product, item);
    if (line) lines.push(line); else gone.push({ id: item.id, name: product ? product.name : 'A dish', reason: error });
  }
  const used = portionsUsed(lines);
  const wanted = Object.fromEntries([...used].map(([id, u]) => [id, u.n]));
  for (const l of lines) {
    const s = day && day.dishes[l.productId];
    l.problem = null;
    if (!s) continue;
    const dayName = sched.name.weekday(day.date);
    if (s.state === 'not_cooked') l.problem = `Not cooked on ${dayName}`;
    else if (s.state === 'sold_out') l.problem = `Sold out for ${dayName}`;
    else if (wanted[l.productId] > s.left) l.problem = `Only ${s.left} left for ${dayName}`;
    if (!l.problem) for (const p of l.parts) { const left = day.dishes[p.productId].left; if (wanted[p.productId] > left) l.problem = `Only ${left} ${p.name} left for ${dayName}, which this needs`; }
    if (l.problem) l.next = nextFor(avail, l.productId, day.date, wanted[l.productId]);
    l.canIncrease = l.qty < MAX_QTY && [l, ...l.parts].every((x) => wanted[x.productId] + x.portions / l.qty <= day.dishes[x.productId].left);
  }
  const subtotal = lines.reduce((s, l) => s + l.unitCents * l.qty, 0);
  const zone = postal.zoneFor(cart.postal, zones);
  const delivery = cart.method === 'delivery' && zone ? zone.fee_cents : 0;
  const discountError = cart.code ? pricing.discountProblem(discount, subtotal, avail.now) : null;
  const valid = cart.code && !discountError ? discount : null;
  const s = avail.settings;
  const totals = pricing.totals({
    lines, deliveryCents: delivery, discount: valid, taxBasisPoints: s.hst_basis_points, taxIncluded: s.prices_include_tax,
    tipCents: tipCents(cart.tip, subtotal - pricing.discountAmount(valid, subtotal), s)
  });
  return {
    ...cart, day, lines, gone, zone, discountError, discount: valid, totals, window: day && day.windows.find((w) => w.start === cart.start),
    count: lines.reduce((n, l) => n + l.qty, 0), problems: lines.filter((l) => l.problem), shortOfMinimum: cart.method === 'delivery' && zone ? Math.max(0, zone.min_cents - subtotal) : 0
  };
}

/** Up to three things to offer with this order: the owner's extras first, otherwise one dish from another section. */
function extras(cart, menu, day) {
  if (!cart.lines.length || !day) return [];
  const have = new Set(cart.lines.map((l) => l.productId)); const sections = new Set(cart.lines.map((l) => l.product.category_slug));
  const free = menu.filter((p) => !have.has(p.id) && day.dishes[p.id].left > 0);
  const chosen = free.filter((p) => p.is_extra).slice(0, 3);
  if (chosen.length || menu.some((p) => p.is_extra)) return chosen;
  return free.filter((p) => !sections.has(p.category_slug)).sort((x, y) => (y.category_slug === 'soup') - (x.category_slug === 'soup') || y.is_popular - x.is_popular).slice(0, 1);
}
/** True when a dish can be added in one tap, because there is nothing to choose. */
const oneTap = (p) => p.sizes.length === 1 && !p.has_spice && !p.groups.some((g) => g.min_select > 0);

module.exports = { extras, oneTap, MAX_QTY, empty, add, buildLine, tipCents, view, text, list };
