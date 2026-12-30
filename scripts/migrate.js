'use strict';
const fs = require('fs');
const path = require('path');
const { pool, query } = require('../repositories/db');

async function migrate() {
  await query('CREATE TABLE IF NOT EXISTS migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
  const done = new Set((await query('SELECT name FROM migrations')).map((r) => r.name));
  const dir = path.join(__dirname, '..', 'database', 'migrations');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '');
    for (const statement of sql.split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean)) await pool.query(statement);
    await query('INSERT INTO migrations (name) VALUES (?)', [file]);
    console.log(`Applied ${file}`);
  }
  console.log('Database is up to date.');
}
module.exports = migrate;
if (require.main === module) migrate().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
