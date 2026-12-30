'use strict';
// Adds the starting menu, hours and zones. Safe to run again: it never overwrites the owner's changes.
const { pool, query, one } = require('../repositories/db');
const seed = require('../database/seeds/catalog.json');

async function run() {
  for (const [i, [slug, name]] of seed.categories.entries()) await query('INSERT IGNORE INTO categories (slug,name,sort) VALUES (?,?,?)', [slug, name, i]);
  // Renamed areas and choices must not come back, so these are only added to an empty table.
  const empty = async (table) => (await one(`SELECT COUNT(*) AS n FROM ${table}`)).n === 0;
  if (await empty('option_groups')) for (const g of seed.groups) {
    const r = await query('INSERT IGNORE INTO option_groups (name,min_select,max_select) VALUES (?,?,?)', [g.name, g.min, g.max]);
    if (r.affectedRows) for (const [i, o] of g.options.entries()) await query('INSERT INTO options (group_id,name,sort) VALUES (?,?,?)', [r.insertId, o, i]);
  }
  for (const [i, p] of seed.products.entries()) {
    const cat = await one('SELECT id FROM categories WHERE slug=?', [p.cat]);
    const r = await query(`INSERT IGNORE INTO products (category_id,slug,name,description,price_cents,is_visible,is_featured,is_popular,has_spice,image_key,image_alt,sort)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [cat.id, p.slug, p.name, p.desc || '', p.price ?? null, p.hidden ? 0 : 1, p.featured || 0, p.popular || 0, p.spice || 0, p.img ? p.slug : '', p.alt || '', i]);
    if (!r.affectedRows) continue;
    await query('INSERT INTO product_sizes (product_id,name,add_cents,sort) VALUES (?,?,0,0)', [r.insertId, 'Regular']);
    if (p.large) await query('INSERT INTO product_sizes (product_id,name,add_cents,sort) VALUES (?,?,?,1)', [r.insertId, 'Large', p.large]);
    if (p.group) await query('INSERT INTO product_option_groups (product_id,group_id) SELECT ?, id FROM option_groups WHERE name=?', [r.insertId, p.group]);
  }
  for (const h of seed.hours) await query('INSERT IGNORE INTO business_hours (weekday,is_open,opens,closes,pickup,delivery) VALUES (?,?,?,?,?,?)', h);
  if (await empty('delivery_zones')) for (const z of seed.zones) await query('INSERT IGNORE INTO delivery_zones (name,prefixes,fee_cents,min_cents,is_placeholder) VALUES (?,?,?,?,1)', z);
  console.log('Menu, hours and delivery zones are in place.');
}
module.exports = run;
if (require.main === module) run().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
