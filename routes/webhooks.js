'use strict';
const express = require('express');
const payments = require('../services/payments');
const orders = require('../services/orders');

const r = express.Router();
r.post('/stripe', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  let event;
  try { event = payments.verifyWebhook(req.body, req.get('stripe-signature')); } catch { return res.status(400).send('Bad signature'); }
  try { await orders.handleEvent(event); return res.json({ received: true }); } catch (err) {
    console.error(`Webhook ${event.id} failed: ${err.message}`);
    return res.status(500).send('Try again'); // Stripe will resend it
  }
});
module.exports = r;
