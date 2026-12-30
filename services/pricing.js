'use strict';
const money = require('./money');

/** Why a discount code cannot be used, or null when it can. `code` is a discount_codes row. */
function discountProblem(code, subtotal, now) {
  if (!code || !code.is_active) return 'That code is not valid.';
  if (code.starts_at && now < code.starts_at) return 'That code has not started yet.';
  if (code.ends_at && now > code.ends_at) return 'That code has expired.';
  if (code.max_uses !== null && code.max_uses !== undefined && code.uses >= code.max_uses) return 'That code has been fully used.';
  if (subtotal < code.min_subtotal_cents) return `That code needs an order of ${money.format(code.min_subtotal_cents)} or more.`;
  return null;
}

function discountAmount(code, subtotal) {
  if (!code) return 0;
  const raw = code.type === 'percent' ? money.percent(subtotal, code.value * 100) : code.value;
  return Math.min(subtotal, raw);
}

/**
 * Totals for an order. HST covers food and delivery after the discount, never the tip.
 * With tax-inclusive prices the HST is taken out of the amount instead of added.
 */
function totals({ lines, deliveryCents = 0, discount = null, tipCents = 0, taxBasisPoints, taxIncluded = false }) {
  const subtotal = lines.reduce((sum, l) => sum + l.unitCents * l.qty, 0);
  const discountCents = discountAmount(discount, subtotal);
  const base = subtotal - discountCents + deliveryCents;
  const tax = taxIncluded
    ? base - Math.floor((base * 10000 + (10000 + taxBasisPoints) / 2) / (10000 + taxBasisPoints))
    : money.percent(base, taxBasisPoints);
  return {
    subtotal, delivery: deliveryCents, discount: discountCents, tax, tip: tipCents, taxIncluded, taxBasisPoints,
    total: base + (taxIncluded ? 0 : tax) + tipCents
  };
}

module.exports = { totals, discountProblem, discountAmount };
