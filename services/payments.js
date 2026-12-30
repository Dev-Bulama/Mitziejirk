'use strict';
/** Card payments. Card details go straight from the browser to Stripe and never reach this server. */
const config = require('../config');
let stripe = null;
if (config.stripe.secretKey) stripe = require('stripe')(config.stripe.secretKey, { maxNetworkRetries: 2, timeout: 15000 });

const fake = {
  createIntent: async (order) => ({ id: `fake_${order.token.slice(0, 20)}`, client_secret: null }),
  getIntent: async () => null, cancelIntent: async () => true, refund: async (ref, cents, key) => ({ id: `fake_refund_${key}` })
};
const live = {
  createIntent: (order) => stripe.paymentIntents.create({
    amount: order.total_cents, currency: 'cad', automatic_payment_methods: { enabled: true },
    description: `Order ${order.number}`, metadata: { order_id: String(order.id), number: order.number }, ...(order.email ? { receipt_email: order.email } : {})
  }, { idempotencyKey: `order-${order.token}` }),
  getIntent: (id) => stripe.paymentIntents.retrieve(id),
  /** False means the money already moved, so the order must not be dropped. */
  async cancelIntent(id) {
    try { await stripe.paymentIntents.cancel(id); return true; } catch (err) {
      const pi = await stripe.paymentIntents.retrieve(id);
      if (pi.status === 'canceled') return true;
      if (pi.status === 'succeeded' || pi.status === 'processing') return false;
      throw err;
    }
  },
  refund: (ref, cents, key) => stripe.refunds.create({ payment_intent: ref, amount: cents }, { idempotencyKey: `refund-${key}` })
};

const adapter = () => (stripe ? live : config.stripe.fake ? fake : null);
const ready = () => Boolean((stripe && config.stripe.publishableKey) || (!stripe && config.stripe.fake));
const isFake = () => !stripe && config.stripe.fake;
/** Throws unless Stripe signed it. An unset secret must never verify anything. */
const verifyWebhook = (rawBody, signature) => { if (!config.stripe.webhookSecret) throw new Error('STRIPE_WEBHOOK_SECRET is not set'); return require('stripe').webhooks.constructEvent(rawBody, signature, config.stripe.webhookSecret); };

/** Methods a customer may use right now. */
function methods(settings, fulfilment) {
  return [
    settings.pay_card && ready() && 'card',
    settings.pay_etransfer && settings.etransfer_email && 'etransfer',
    settings.pay_pickup && fulfilment === 'pickup' && 'pickup'
  ].filter(Boolean);
}

module.exports = { ready, isFake, methods, verifyWebhook, createIntent: (o) => adapter().createIntent(o), getIntent: (id) => adapter().getIntent(id), cancelIntent: (id) => adapter().cancelIntent(id), refund: (...a) => adapter().refund(...a) };
