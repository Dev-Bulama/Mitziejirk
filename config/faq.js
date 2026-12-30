'use strict';
/** Questions and answers, written from the live settings so they never go out of date. */
module.exports = (s, sched, money) => [
  ['How far ahead do I need to order?', `At least ${s.lead_hours} hours before your time window. You can book up to ${s.horizon_days} days ahead. For catering, please give us ${s.catering_lead_hours} hours, and ${s.catering_lead_hours + 24} if you can.`],
  ['Can I order for today?', `Not if it is less than ${s.lead_hours} hours away. We shop and cook for the orders we have, so everything is made for you.`],
  ['Do you deliver?', 'Yes, on the days marked for delivery, to selected Etobicoke postal codes. Enter your postal code on the delivery page to see the fee and minimum.'],
  ['Where do I pick up?', `${s.street}, ${s.city}, ${s.province} ${s.postal_code}. Come during the time window you chose.`],
  ['How do I pay?', 'You pay when you order. Checkout shows the ways to pay that are open right now.'],
  ['Can I cancel?', `Yes, for free, up to ${s.cancel_hours} hours before your time window. Use the link in your confirmation email. After that, please call us. An order placed very close to the ${s.lead_hours}-hour limit may already be past the free cancellation time.`],
  ['What if a dish is sold out?', 'We cook a set number of portions each day. If your dish is gone, the menu shows the next day you can have it.'],
  ['Which dishes contain allergens?', `Please call us at ${s.phone} before you order if you have an allergy.`]
];
