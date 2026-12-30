'use strict';
const mysql = require('mysql2/promise');
const { db } = require('../config');

// MySQL 8 logins need the server's public key. Asking for it is only safe when the database is on this same machine.
const local = ['localhost', '127.0.0.1', '::1'].includes(db.host);
const pool = mysql.createPool({ ...db, allowPublicKeyRetrieval: local, charset: 'utf8mb4', timezone: 'Z', dateStrings: ['DATE'], waitForConnections: true });
// Every connection speaks UTC, so CURRENT_TIMESTAMP matches the UTC values the app writes.
pool.pool.on('connection', (c) => c.query("SET time_zone = '+00:00'"));

const clean = (params) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p));

/** Run a prepared statement on the pool, or on a transaction's connection. */
async function query(sql, params = [], conn = pool) {
  const [rows] = await conn.execute(sql, clean(params));
  return rows;
}
const one = async (sql, params, conn) => (await query(sql, params, conn))[0] || null;

/** For IN (...) lists. Returns '?,?,?' and never an empty list. */
const marks = (list) => (list.length ? list.map(() => '?').join(',') : 'NULL');

/** READ COMMITTED so counts taken after a row lock see everything already committed. Retries deadlocks. */
async function transaction(work, attempt = 1) {
  const conn = await pool.getConnection();
  let released = false;
  try {
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    conn.release();
    released = true;
    if (err.code === 'ER_LOCK_DEADLOCK' && attempt < 6) {
      await new Promise((r) => { setTimeout(r, Math.random() * 40 * attempt); });
      return transaction(work, attempt + 1);
    }
    throw err;
  } finally {
    if (!released) conn.release();
  }
}

module.exports = { pool, query, one, marks, transaction };
