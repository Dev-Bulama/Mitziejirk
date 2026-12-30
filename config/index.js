'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const env = process.env;
const production = env.NODE_ENV === 'production';

function secret(name) {
  if (env[name]) return env[name];
  if (production) throw new Error(`${name} must be set in the environment. See .env.example.`);
  return `dev-only-${name}`;
}

module.exports = {
  production,
  port: env.PORT || 3000,
  siteUrl: (env.SITE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  staging: env.STAGING === '1', // keeps a test copy out of Google
  trustProxy: env.TRUST_PROXY === undefined ? 1 : Number(env.TRUST_PROXY),
  sessionSecret: secret('SESSION_SECRET'),
  cronSecret: secret('CRON_SECRET'),
  uploadDir: path.resolve(env.UPLOAD_DIR || path.join(__dirname, '..', 'storage', 'uploads')),
  outboxDir: path.join(__dirname, '..', 'storage', 'outbox'),
  db: {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || 'mitzies',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'mitzies',
    connectionLimit: Number(env.DB_POOL || 5)
  },
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY || '',
    publishableKey: env.STRIPE_PUBLISHABLE_KEY || '',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
    // Stand-in for card payments while developing. Ignored in production.
    fake: !production && env.FAKE_PAYMENTS === '1'
  },
  uber: {
    clientId: env.UBER_CLIENT_ID || '', clientSecret: env.UBER_CLIENT_SECRET || '', customerId: env.UBER_CUSTOMER_ID || '',
    fake: !production && env.FAKE_COURIER === '1'
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 465),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASSWORD || '',
    from: env.MAIL_FROM || "Mitzie's Jerk Kitchen <info@mitziesjerkkitchen.ca>"
  }
};
