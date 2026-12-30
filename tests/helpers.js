'use strict';
// Each test file gets its own database, so files can run side by side.
const path = require('path');
module.exports = async function setup(name, env = {}) {
  if (!process.env.TEST_DB_USER && process.env.NODE_ENV === 'production') throw new Error('Refusing to run tests in production.');
  require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
  process.env.DB_NAME = `mitzies_test_${name}`;
  process.env.FAKE_PAYMENTS = '1';
  process.env.STRIPE_SECRET_KEY = '';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_only';
  process.env.SMTP_HOST = '';
  process.env.NODE_ENV = 'test';
  Object.assign(process.env, env);
  const mysql = require('mysql2/promise');
  const c = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: process.env.DB_PORT || 3306, user: process.env.DB_USER || 'mitzies', password: process.env.DB_PASSWORD, allowPublicKeyRetrieval: true });
  await c.query(`DROP DATABASE IF EXISTS \`${process.env.DB_NAME}\``);
  await c.query(`CREATE DATABASE \`${process.env.DB_NAME}\` CHARACTER SET utf8mb4`);
  await c.end();
  console.log = () => {};
  await require('../scripts/migrate')();
  await require('../scripts/seed')();
  const db = require('../repositories/db');
  const settings = require('../repositories/settings');
  await settings.set('etransfer_email', 'pay@example.com');
  await settings.set('pay_pickup', true);
  return db;
};
