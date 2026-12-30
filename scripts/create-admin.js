'use strict';
// node scripts/create-admin.js "Mitzie" mitzie@example.com
// Asks for a password, so it never appears in the command history. Also resets an existing owner's password.
const readline = require('readline');
const bcrypt = require('bcryptjs');
const { pool, query } = require('../repositories/db');

const [name, email] = process.argv.slice(2);
if (!name || !/^\S+@\S+\.\S+$/.test(email || '')) { console.error('Use: node scripts/create-admin.js "Name" email@example.com'); process.exit(1); }
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('Password (12 characters or more): ', async (password) => {
  rl.close();
  try {
    if (password.length < 12) throw new Error('Please use 12 characters or more.');
    await query("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'owner') ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash), is_active=1, role='owner'", [name, email.toLowerCase(), await bcrypt.hash(password, 12)]);
    console.log(`${email} can now sign in at /admin`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  await pool.end();
});
