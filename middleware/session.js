'use strict';
const session = require('express-session');
const config = require('../config');
const { query, one } = require('../repositories/db');

const WEEK = 7 * 24 * 3600000;
const until = (s) => new Date(s.cookie && s.cookie.expires ? s.cookie.expires : Date.now() + WEEK);

/** Sessions in MySQL, so a restart never signs anyone out or empties a cart. */
class Store extends session.Store {
  get(sid, cb) { one('SELECT data FROM sessions WHERE sid=? AND expires_at > UTC_TIMESTAMP()', [sid]).then((r) => cb(null, r ? JSON.parse(r.data) : null)).catch(cb); }
  set(sid, s, cb) { query('INSERT INTO sessions (sid,expires_at,data) VALUES (?,?,?) ON DUPLICATE KEY UPDATE expires_at=VALUES(expires_at), data=VALUES(data)', [sid, until(s), JSON.stringify(s)]).then(() => cb && cb(null)).catch((e) => cb && cb(e)); }
  touch(sid, s, cb) { query('UPDATE sessions SET expires_at=? WHERE sid=?', [until(s), sid]).then(() => cb && cb(null)).catch((e) => cb && cb(e)); }
  destroy(sid, cb) { query('DELETE FROM sessions WHERE sid=?', [sid]).then(() => cb && cb(null)).catch((e) => cb && cb(e)); }
}

module.exports = session({
  store: new Store(), name: 'mjk', secret: config.sessionSecret, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: WEEK }
});
