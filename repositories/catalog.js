'use strict';
const { query, one, transaction } = require('./db');

const categories = () => query('SELECT * FROM categories ORDER BY sort, name');

/** Products with category, sizes and option groups attached. */
async function products({ visibleOnly = false } = {}, conn) {
  const rows = await query(`SELECT p.*, c.name AS category_name, c.slug AS category_slug, c.sort AS category_sort
    FROM products p JOIN categories c ON c.id = p.category_id ${visibleOnly ? 'WHERE p.is_visible = 1 AND p.price_cents IS NOT NULL' : ''}
    ORDER BY c.sort, p.sort, p.name`, [], conn);
  const sizes = await query('SELECT * FROM product_sizes ORDER BY sort, id', [], conn);
  const groups = await query('SELECT pg.product_id, g.* FROM product_option_groups pg JOIN option_groups g ON g.id = pg.group_id ORDER BY pg.sort', [], conn);
  const options = await query('SELECT * FROM options ORDER BY sort, id', [], conn);
  const parts = await query('SELECT k.pack_id, k.product_id, k.portions, p.name FROM pack_items k JOIN products p ON p.id = k.product_id ORDER BY p.sort, p.name', [], conn);
  const by = new Map(rows.map((p) => [p.id, Object.assign(p, { sizes: [], groups: [], parts: [], days: p.days_cooked.split(',').filter(Boolean).map(Number) })]));
  for (const s of sizes) if (by.has(s.product_id)) by.get(s.product_id).sizes.push(s);
  for (const g of groups) if (by.has(g.product_id)) by.get(g.product_id).groups.push({ ...g, options: options.filter((o) => o.group_id === g.id) });
  for (const k of parts) if (by.has(k.pack_id)) by.get(k.pack_id).parts.push({ productId: k.product_id, name: k.name, portions: k.portions });
  return rows;
}

const optionGroups = async () => {
  const options = await query('SELECT * FROM options ORDER BY sort, id');
  return (await query('SELECT * FROM option_groups ORDER BY name')).map((g) => ({ ...g, options: options.filter((o) => o.group_id === g.id) }));
};

const FIELDS = ['category_id', 'slug', 'name', 'description', 'price_cents', 'compare_at_cents', 'is_visible', 'is_featured', 'is_popular', 'has_spice', 'image_key', 'image_alt', 'daily_limit', 'days_cooked', 'allergens', 'is_extra'];

/** Create or update a dish together with its sizes and option groups. */
function save(id, data, sizes, groupIds, parts = []) {
  return transaction(async (conn) => {
    const values = FIELDS.map((f) => data[f]);
    if (data.is_featured) await query('UPDATE products SET is_featured = 0', [], conn);
    if (id) await query(`UPDATE products SET ${FIELDS.map((f) => `${f}=?`).join(',')} WHERE id=?`, [...values, id], conn);
    else id = (await query(`INSERT INTO products (${FIELDS.join(',')},sort) VALUES (${FIELDS.map(() => '?').join(',')},100)`, values, conn)).insertId;
    const keep = sizes.map((s) => s.name);
    for (const old of await query('SELECT id,name FROM product_sizes WHERE product_id=?', [id], conn)) if (!keep.includes(old.name)) await query('DELETE FROM product_sizes WHERE id=?', [old.id], conn);
    for (const [i, s] of sizes.entries()) {
      await query('INSERT INTO product_sizes (product_id,name,add_cents,portions,sort) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE add_cents=VALUES(add_cents), portions=VALUES(portions), sort=VALUES(sort)', [id, s.name, s.add_cents, s.portions, i], conn);
    }
    await query('DELETE FROM product_option_groups WHERE product_id=?', [id], conn);
    for (const g of groupIds) await query('INSERT INTO product_option_groups (product_id,group_id) VALUES (?,?)', [id, g], conn);
    await query('DELETE FROM pack_items WHERE pack_id=?', [id], conn);
    for (const k of parts) await query('INSERT INTO pack_items (pack_id,product_id,portions) VALUES (?,?,?)', [id, k.productId, k.portions], conn);
    return id;
  });
}

function saveGroup(id, { name, min, max }, options, dishIds) {
  return transaction(async (conn) => {
    if (id) await query('UPDATE option_groups SET name=?,min_select=?,max_select=? WHERE id=?', [name, min, max, id], conn);
    else id = (await query('INSERT INTO option_groups (name,min_select,max_select) VALUES (?,?,?)', [name, min, max], conn)).insertId;
    const names = options.map((o) => o.name);
    for (const old of await query('SELECT id,name FROM options WHERE group_id=?', [id], conn)) if (!names.includes(old.name)) await query('DELETE FROM options WHERE id=?', [old.id], conn);
    for (const [i, o] of options.entries()) await query('INSERT INTO options (group_id,name,add_cents,sort) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE add_cents=VALUES(add_cents), sort=VALUES(sort)', [id, o.name, o.add_cents, i], conn);
    await query('DELETE FROM product_option_groups WHERE group_id=?', [id], conn);
    for (const d of dishIds) await query('INSERT INTO product_option_groups (product_id,group_id) SELECT id, ? FROM products WHERE id=?', [id, d], conn);
    return id;
  });
}

const removeGroup = (id) => query('DELETE FROM option_groups WHERE id=?', [id]);
const setVisible = (id, on) => query('UPDATE products SET is_visible=? WHERE id=? AND (price_cents IS NOT NULL OR ?=0)', [on, id, on]);
const slugTaken = (slug, id) => one('SELECT id FROM products WHERE slug=? AND id<>?', [slug, id || 0]);
const approvedReviews = () => query('SELECT * FROM reviews WHERE is_approved=1 ORDER BY created_at DESC LIMIT 6');

module.exports = { categories, products, optionGroups, save, saveGroup, removeGroup, setVisible, slugTaken, approvedReviews };
