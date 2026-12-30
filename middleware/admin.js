'use strict';
const repo = require('../repositories/admin');
const settingsRepo = require('../repositories/settings');

const NAV = [
  ['/admin', 'Today', 'clock', ['owner', 'kitchen']], ['/admin/cook-sheet', 'Cook sheet', 'pot', ['owner', 'kitchen']], ['/admin/orders', 'Orders', 'list', ['owner', 'kitchen']],
  ['/admin/weekly', 'Weekly orders', 'calendar', ['owner']], ['/admin/calendar', 'Calendar', 'calendar', ['owner']], ['/admin/stock', 'Portions', 'check', ['owner']], ['/admin/menu', 'Menu', 'bag', ['owner']], ['/admin/shopping', 'Shopping list', 'store', ['owner']],
  ['/admin/catering', 'Catering', 'user', ['owner']], ['/admin/delivery', 'Delivery', 'truck', ['owner', 'driver']], ['/admin/customers', 'Customers', 'phone', ['owner']], ['/admin/discounts', 'Discount codes', 'plus', ['owner']],
  ['/admin/reports', 'Reports', 'print', ['owner']], ['/admin/settings', 'Settings', 'menu', ['owner']]
];
const homeFor = (role) => (role === 'driver' ? '/admin/delivery' : '/admin');

async function signedIn(req, res, next) {
  try {
    const user = req.session.admin ? await repo.userById(req.session.admin.id) : null; // checked every time, so removing someone works at once
    if (!user) {
      delete req.session.admin;
      if (req.method === 'GET' && !req.path.startsWith('/poll')) req.session.adminNext = req.originalUrl;
      return res.redirect(303, '/admin/login');
    }
    req.user = user;
    Object.assign(res.locals, { user, s: await settingsRepo.all(), nav: NAV.filter((n) => n[3].includes(user.role)), path: `/admin${req.path === '/' ? '' : req.path}`, flash: req.session.adminFlash || [] });
    if (req.method === 'GET' && req.session.adminFlash && !req.path.startsWith('/poll')) delete req.session.adminFlash;
    res.set('Cache-Control', 'no-store');
    return next();
  } catch (err) { return next(err); }
}
const allow = (...roles) => (req, res, next) => {
  if (roles.includes(req.user.role)) return next();
  const err = new Error('You do not have access to that page. Ask the owner if you need it.'); err.status = 403; err.expose = true;
  return next(err);
};
module.exports = { signedIn, allow, homeFor };
