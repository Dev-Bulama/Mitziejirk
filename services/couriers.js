'use strict';
/**
 * Books Uber Direct couriers. Endpoints follow Uber's own SDK (npm: uber-direct 0.1.8).
 * Without keys nothing here runs, and couriers are booked by hand.
 */
const crypto = require('crypto');
const config = require('../config');
const repo = require('../repositories/orders');
const settingsRepo = require('../repositories/settings');
const money = require('./money');

class CourierError extends Error { constructor(message, { refused = true } = {}) { super(message); this.friendly = true; this.refused = refused; } }
const uber = config.uber;
const isFake = () => !uber.clientId && uber.fake;
const ready = () => Boolean((uber.clientId && uber.clientSecret && uber.customerId) || isFake());

async function send(url, options) {
  let res; let data;
  try { res = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) }); data = await res.json().catch(() => ({})); } catch { throw new CourierError('Uber did not answer. Please check your Uber Direct page before you try again.', { refused: false }); }
  if (res.status === 409) throw new CourierError('Uber may already have this booking. Check your Uber Direct page. If it is there, choose Uber Direct below and paste its link.', { refused: false });
  if (!res.ok) throw new CourierError(`Uber said no: ${String(data.message || data.error_description || data.error || `error ${res.status}`).slice(0, 200)}`, { refused: res.status < 500 });
  return data;
}
let token = null;
async function auth() {
  if (token && token.until > Date.now()) return token.value;
  const r = await send('https://login.uber.com/oauth/v2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: uber.clientId, client_secret: uber.clientSecret, grant_type: 'client_credentials', scope: 'eats.deliveries' }).toString() });
  if (!r.access_token) throw new CourierError('Uber did not accept the keys on the server.');
  token = { value: r.access_token, until: Date.now() + Math.max(60, Number(r.expires_in || 3600) - 300) * 1000 };
  return token.value;
}
const api = async (path, body, method = 'POST') => send(`https://api.uber.com/v1/customers/${encodeURIComponent(uber.customerId)}${path}`, { method, headers: { Authorization: `Bearer ${await auth()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
const live = { quote: (b) => api('/delivery_quotes', b), create: (b) => api('/deliveries', b), get: (id) => api(`/deliveries/${encodeURIComponent(id)}`, null, 'GET'), cancel: (id) => api(`/deliveries/${encodeURIComponent(id)}/cancel`, {}) };
// Development only: a stand-in, so the screens can be checked without an account.
const fake = {
  quote: async () => ({ id: 'fake_quote', fee: 899, currency: 'cad' }), create: async () => ({ id: `fake_${crypto.randomBytes(6).toString('hex')}`, fee: 899, status: 'pending', tracking_url: 'https://example.com/demo-tracking' }),
  get: async (id) => ({ id, status: 'pending' }), cancel: async (id) => ({ id, status: 'canceled' })
};
const adapter = () => (isFake() ? fake : live);

const phone = (p) => { const d = String(p).replace(/\D/g, ''); return `+${d.length === 10 ? '1' : ''}${d}`; };
const https = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && x.href.length <= 500 ? x.href : ''; } catch { return ''; } };
/** The courier should arrive when the time window starts, or as soon as possible if that has passed. */
const readyAt = (o, now) => new Date(Math.max(o.slot_start_utc.getTime(), now.getTime() + 10 * 60000)).toISOString();
const places = (o, s) => ({
  pickup_address: `${s.street}, ${s.city}, ${s.province} ${s.postal_code}, Canada`, pickup_phone_number: phone(s.phone),
  dropoff_address: `${o.address_line1}, ${o.address_city}, ON ${o.address_postal}, Canada`, dropoff_phone_number: phone(o.phone)
});

function check(o) {
  if (!ready()) throw new CourierError('Uber Direct is not connected. Its keys need to be added on the server.');
  if (o.fulfilment !== 'delivery' || !['confirmed', 'cooking'].includes(o.status)) throw new CourierError('A courier can only be booked for a delivery that has not left yet.');
  if (!o.paid_at) throw new CourierError('This order is not paid yet. Couriers do not collect money for you.');
  if (o.courier || o.driver_id) throw new CourierError('Someone is already set to deliver this order. Choose "Nobody yet" and save first.');
}
/** The price today, in cents. Books nothing. */
async function quote(o, now = new Date()) {
  check(o);
  const s = await settingsRepo.all();
  const q = await adapter().quote({ ...places(o, s), pickup_ready_dt: readyAt(o, now), manifest_total_value: o.subtotal_cents });
  if (!q.id || !Number.isInteger(q.fee)) throw new CourierError('Uber did not give a price for this address.');
  if (q.currency && String(q.currency).toLowerCase() !== 'cad') throw new CourierError(`Uber gave a price in ${q.currency}, not Canadian dollars, so nothing was booked.`);
  return q;
}

const busy = new Set(); // one booking at a time per order; Uber's idempotency key covers the rest
async function book(id, { now = new Date() } = {}) {
  if (busy.has(id)) throw new CourierError('This courier is being booked right now.');
  busy.add(id);
  try {
    const o = await repo.byId(id); check(o);
    try {
      const s = await settingsRepo.all();
      const q = await quote(o, now);
      if (q.fee > s.courier_max * 100) throw new CourierError(`Uber wants ${money.format(q.fee)}, more than your limit of ${money.format(s.courier_max * 100)}. Nothing was booked.`);
      const notes = [o.address_unit && `Unit ${o.address_unit}`, o.address_buzzer && `Buzzer ${o.address_buzzer}`, o.drop_off === 'lobby' && 'Meet in the lobby', o.driver_notes].filter(Boolean).join('. ').slice(0, 280);
      const key = `${o.number}-${o.courier_tries}`;
      const d = await adapter().create({
        ...places(o, s), quote_id: q.id, pickup_name: s.business_name, pickup_business_name: s.business_name, pickup_notes: `Order ${o.number}`, dropoff_name: o.name, dropoff_notes: notes,
        deliverable_action: o.drop_off === 'door' ? 'deliverable_action_leave_at_door' : 'deliverable_action_meet_at_door', pickup_ready_dt: readyAt(o, now),
        manifest_reference: o.number, manifest_total_value: o.subtotal_cents, manifest_items: o.items.map((i) => ({ name: i.name, quantity: i.qty, size: 'small', price: i.unit_cents })), external_id: key, idempotency_key: key
      });
      if (!d.id) throw new CourierError('Uber did not confirm the booking. Check your Uber Direct page before you try again.', { refused: false });
      await repo.update(id, { courier: 'uber', courier_ref: String(d.id).slice(0, 100), courier_url: https(d.tracking_url), courier_cents: Number.isInteger(d.fee) ? d.fee : q.fee, courier_status: String(d.status || 'pending').slice(0, 30), courier_note: '' });
      return repo.byId(id);
    } catch (err) {
      if (!(err instanceof CourierError)) throw err;
      // After a clear refusal the next try is a new booking. After silence it repeats the same one, so Uber can spot it.
      await repo.update(id, { courier_status: 'failed', courier_note: err.message.slice(0, 300), courier_tries: o.courier_tries + (err.refused ? 1 : 0) });
      throw err;
    }
  } finally { busy.delete(id); }
}
const cleared = (o, status, note = '') => ({ courier: '', courier_ref: '', courier_url: '', courier_cents: null, courier_status: status, courier_note: note, courier_tries: o.courier_tries + 1 });
/** Cancel a courier this site booked. Uber may still charge for it. */
async function release(o) {
  if (!o.courier_ref) return false;
  try { await adapter().cancel(o.courier_ref); } catch (err) {
    await repo.update(o.id, { courier_status: 'cancel_failed', courier_note: err.message.slice(0, 300) });
    throw new CourierError(`The courier is still booked. ${err.message}`);
  }
  await repo.update(o.id, cleared(o, ''));
  return true;
}
/** Ask Uber where a delivery is. Returns the order status it implies, if any. */
async function refresh(o) {
  const d = await adapter().get(o.courier_ref); const status = String(d.status || '').slice(0, 30);
  if (['canceled', 'cancelled'].includes(status)) { await repo.update(o.id, cleared(o, 'canceled', 'Uber cancelled this courier. Book another one.')); return null; }
  await repo.update(o.id, { courier_status: status || o.courier_status, ...(https(d.tracking_url) ? { courier_url: https(d.tracking_url) } : {}), ...(Number.isInteger(d.fee) ? { courier_cents: d.fee } : {}), ...(status === 'returned' ? { courier_note: 'The courier could not deliver it and brought it back.' } : {}) });
  return { pickup_complete: 'out_for_delivery', dropoff: 'out_for_delivery', delivered: 'completed' }[status] || null;
}
const STATUS = { pending: 'Looking for a courier', pickup: 'Courier on the way to you', pickup_complete: 'Courier has the food', dropoff: 'Courier is near the customer', delivered: 'Delivered', returned: 'Brought back', cancel_failed: 'Could not cancel' };
module.exports = { CourierError, ready, isFake, quote, book, release, refresh, STATUS };
