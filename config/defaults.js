'use strict';
// Every value the owner can change. Stored overrides live in the `settings` table.
// `placeholder: true` marks numbers nobody has confirmed yet; the admin shows a "confirm" tag on them.
const S = (group, label, type, value, extra = {}) => ({ group, label, type, value, ...extra });

module.exports = {
  business_name: S('Kitchen', 'Business name', 'text', "Mitzie's Jerk Kitchen"),
  street: S('Kitchen', 'Street address', 'text', '20 Lockport Ave'),
  city: S('Kitchen', 'City', 'text', 'Etobicoke'),
  province: S('Kitchen', 'Province', 'text', 'ON'),
  postal_code: S('Kitchen', 'Postal code', 'text', 'M8Z 2R7'),
  phone: S('Kitchen', 'Phone', 'text', '+1 289-681-6086'),
  email: S('Kitchen', 'Public email', 'text', 'info@mitziesjerkkitchen.ca'),
  owner_email: S('Kitchen', 'Send new-order emails to', 'text', 'info@mitziesjerkkitchen.ca'),
  instagram: S('Kitchen', 'Instagram link', 'text', 'https://www.instagram.com/jerkmitzies'),
  tiktok: S('Kitchen', 'TikTok link', 'text', 'https://www.tiktok.com/@mitzies.jerk.kitc'),
  facebook: S('Kitchen', 'Facebook link', 'text', 'https://www.facebook.com/share/1CGqY5FVaY/'),
  paused: S('Kitchen', 'Stop taking new orders', 'bool', false, { help: 'Customers can still look at the menu and track orders.' }),
  paused_message: S('Kitchen', 'Message while orders are stopped', 'text', 'We are taking a short break. Please check back soon.'),

  lead_hours: S('Ordering', 'Hours of notice for orders', 'int', 24, { min: 0, max: 168 }),
  catering_lead_hours: S('Ordering', 'Hours of notice for catering', 'int', 48, { min: 24, max: 720 }),
  horizon_days: S('Ordering', 'Days ahead customers can book', 'int', 14, { min: 3, max: 60 }),
  window_minutes: S('Ordering', 'Length of a time window (minutes)', 'int', 60, { min: 15, max: 240 }),
  max_orders_per_window: S('Ordering', 'Orders per time window', 'int', 8, { placeholder: true, min: 1, max: 200 }),
  default_portions: S('Ordering', 'Portions per dish per day', 'int', 20, { placeholder: true, min: 0, max: 1000, help: 'Used when a dish has no limit of its own.' }),
  low_stock_at: S('Ordering', 'Show "Only X left" at', 'int', 5, { min: 0, max: 50 }),
  cancel_hours: S('Ordering', 'Free cancellation until (hours before)', 'int', 24, { min: 0, max: 168 }),

  hst_basis_points: S('Money', 'HST rate (%)', 'percent', 1300, { placeholder: true, min: 0, max: 3000 }),
  prices_include_tax: S('Money', 'Menu prices already include HST', 'bool', false, { placeholder: true }),
  hst_number: S('Money', 'HST number (shown on receipts)', 'text', ''),
  tips_enabled: S('Money', 'Ask for an optional tip', 'bool', true, { placeholder: true }),

  pay_card: S('Payment', 'Cards, Apple Pay and Google Pay', 'bool', true, { help: 'Only shows once Stripe keys are added to the server.' }),
  pay_etransfer: S('Payment', 'Interac e-Transfer', 'bool', true, { help: 'Only shows once an e-Transfer email is saved below.' }),
  etransfer_email: S('Payment', 'e-Transfer email', 'text', '', { placeholder: true }),
  pay_pickup: S('Payment', 'Pay at pickup', 'bool', false),
  hold_minutes: S('Payment', 'Minutes portions are held during card payment', 'int', 15, { min: 5, max: 60 }),
  etransfer_hold_minutes: S('Payment', 'Minutes to wait for an e-Transfer', 'int', 120, { placeholder: true, min: 15, max: 1440 }),

  weekly_enabled: S('Weekly', 'Let customers repeat an order every week', 'bool', true, { placeholder: true, help: 'They pay by e-Transfer or at pickup, so one of those must be on. Cards are not charged by themselves.' }),
  weekly_days_ahead: S('Weekly', 'Days ahead to place weekly orders', 'int', 3, { placeholder: true, min: 2, max: 10 }),
  courier_auto: S('Couriers', 'Book an Uber Direct courier when you press Start cooking', 'bool', false, { help: 'Needs Uber Direct keys on the server. Each booking costs you money. It skips orders that are unpaid or already have a driver.' }),
  courier_max: S('Couriers', 'Most to pay for one courier ($)', 'int', 15, { placeholder: true, min: 1, max: 200 }),

  cook_sheet_hour: S('Messages', 'Hour to email tomorrow\'s cook sheet (0-23)', 'int', 18, { min: 0, max: 23 }),
  sms_enabled: S('Messages', 'Send text messages', 'bool', false, { help: 'Needs a text message provider to be connected first.' }),

  story_text: S('Website', 'Our story, in Mitzie\'s words', 'textarea', '', { placeholder: true, help: 'Until this is filled in, the page shows only confirmed facts.' }),
  allergens_confirmed: S('Website', 'Show allergens on dishes', 'bool', false, { help: 'Turn on only after checking every dish.' }),
  legal_reviewed: S('Website', 'Legal pages have been reviewed', 'bool', false)
};
