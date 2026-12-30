'use strict';
/** Portions a set of lines takes, by dish. A pack counts as itself and as every dish inside it. */
function portionsUsed(lines) {
  const used = new Map();
  const take = (id, name, n) => { if (id) used.set(id, { name, n: (used.get(id)?.n || 0) + n }); };
  for (const l of lines) {
    take(l.productId, l.name, l.portions);
    for (const p of l.parts || []) take(p.productId, p.name, p.portions);
  }
  return used;
}
/** Order rows from the database, in the same shape as cart lines. */
const fromOrder = (items) => items.map((i) => ({ productId: i.product_id, name: i.name, portions: i.portions, parts: i.parts.map((p) => ({ productId: p.product_id, name: p.name, portions: p.portions })) }));
module.exports = { portionsUsed, fromOrder };
