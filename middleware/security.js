'use strict';
const crypto = require('crypto');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const config = require('../config');

const headers = helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://js.stripe.com'], scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'", "'unsafe-inline'"], // Stripe's payment form sets inline styles
    imgSrc: ["'self'", 'data:', 'blob:', 'https://*.stripe.com'], fontSrc: ["'self'"], connectSrc: ["'self'", 'https://api.stripe.com'],
    frameSrc: ['https://js.stripe.com', 'https://hooks.stripe.com'], frameAncestors: ["'none'"], formAction: ["'self'", 'https://checkout.stripe.com'], baseUri: ["'self'"], objectSrc: ["'none'"],
    upgradeInsecureRequests: config.production ? [] : null
  } },
  strictTransportSecurity: config.production && { maxAge: 31536000, includeSubDomains: false }, // the owner may have other subdomains
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
});

/** Signed double-submit token. Works before a session exists, so just browsing never creates one. */
const sign = (value) => crypto.createHmac('sha256', config.sessionSecret).update(`csrf:${value}`).digest('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const readCookie = (req, name) => { const m = `; ${req.headers.cookie || ''}`.match(new RegExp(`; ${name}=([^;]+)`)); return m ? m[1] : ''; };

function csrf(req, res, next) {
  let value = readCookie(req, 'mjk_csrf');
  if (!/^[a-f0-9]{32}$/.test(value)) {
    value = crypto.randomBytes(16).toString('hex');
    if (req.method === 'GET') res.cookie('mjk_csrf', value, { httpOnly: true, sameSite: 'lax', secure: config.production });
  }
  res.locals.csrf = sign(value);
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  const sent = String((req.body && req.body._csrf) || req.get('x-csrf-token') || req.query._csrf || '');
  if ((origin && origin !== 'null' && origin.replace(/^https?:\/\//, '') !== req.get('host')) || !same(sent, sign(value))) {
    const err = new Error('This page was open for too long. Please go back, refresh and try again.');
    err.status = 403; err.expose = true;
    return next(err);
  }
  if (req.body) delete req.body._csrf;
  return next();
}

const limit = (minutes, max, message) => rateLimit({
  windowMs: minutes * 60000, limit: process.env.NODE_ENV === 'test' ? 10000 : max, standardHeaders: 'draft-7', legacyHeaders: false, validate: { trustProxy: false },
  handler: (req, res, next) => { const e = new Error(message); e.status = 429; e.expose = true; next(e); }
});
const slow = (m) => `Too many tries. Please wait ${m} minutes, or call the kitchen.`;

module.exports = { headers, csrf, limits: { login: limit(15, 10, slow(15)), checkout: limit(10, 30, slow(10)), track: limit(15, 20, slow(15)), forms: limit(60, 8, slow(60)) } };
