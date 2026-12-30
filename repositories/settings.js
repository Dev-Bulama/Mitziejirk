'use strict';
const { query } = require('./db');
const defaults = require('../config/defaults');

/** All settings as plain values, with stored overrides applied. */
async function all(conn) {
  const out = {};
  for (const [k, d] of Object.entries(defaults)) out[k] = d.value;
  for (const row of await query('SELECT name, value FROM settings', [], conn)) {
    if (row.name in defaults) out[row.name] = JSON.parse(row.value);
  }
  return out;
}
const storedNames = async () => new Set((await query('SELECT name FROM settings')).map((r) => r.name));
const set = (name, value) => query('INSERT INTO settings (name,value) VALUES (?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)', [name, JSON.stringify(value)]);

module.exports = { all, set, storedNames };
