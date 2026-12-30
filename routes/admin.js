'use strict';
const express = require('express');
const multer = require('multer');
const a = require('../controllers/admin');
const render = require('../middleware/render');
const { signedIn, allow } = require('../middleware/admin');
const { limits } = require('../middleware/security');

const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 200 } }).single('photo');
/** The form's token is in the address for uploads, because it is checked before the file is read. */
const photo = (req, res, next) => upload(req, res, (err) => { if (err) { err.status = 422; err.expose = true; err.message = 'That photo is too large. Please choose one under 12 MB.'; } next(err); });

const r = express.Router();
r.use(render('admin/layout'));
r.get('/login', a.loginPage);
r.post('/login', limits.login, h(a.login));
r.use(signedIn);
r.post('/logout', a.logout);

const all = allow('owner', 'kitchen', 'driver'); const team = allow('owner', 'kitchen'); const owner = allow('owner');
r.get('/poll', team, h(a.poll));
r.get('/delivery', allow('owner', 'driver'), h(a.deliveryPage));
r.get('/orders/new', owner, h((req, res) => a.phoneForm(req, res)));
r.post('/orders/new', owner, h(a.phoneSave));
r.get('/orders', team, h(a.ordersPage));
r.get('/orders/:id', all, h(a.loadOrder), h(a.orderPage));
r.post('/orders/:id/advance', all, h(a.loadOrder), h(a.orderAdvance));
for (const [path, fn] of [['paid', a.orderPaid], ['cancel', a.orderCancel], ['refund', a.orderRefund], ['refund-sent', a.refundSent], ['move', a.orderMove], ['driver', a.orderDriver], ['courier', a.orderCourier]]) r.post(`/orders/:id/${path}`, owner, h(a.loadOrder), h(fn));

r.get('/', (req, res, next) => (req.user.role === 'driver' ? res.redirect('/admin/delivery') : next()), team, h(a.todayPage));
r.get('/cook-sheet', team, h(a.cookSheet));

r.use(owner);
r.get('/weekly', h(a.weeklyList));
r.post('/weekly/:id', h(a.weeklyChange));
r.get('/calendar', h(a.calendar));
r.post('/hours', h(a.hoursSave));
r.get('/calendar/:date', h(a.dayPage));
r.post('/calendar/:date', h(a.daySave));
r.post('/calendar/:date/toggle', h(a.dayToggle));
r.get('/menu', h(a.menuPage));
r.post('/menu/choices', h(a.groupSave));
r.post('/menu/choices/remove', h(a.groupRemove));
r.get('/menu/new', h((req, res, next) => a.dishForm(req, res, next)));
r.post('/menu/new', photo, h(a.dishSave));
r.get('/menu/:id', h((req, res, next) => a.dishForm(req, res, next)));
r.post('/menu/:id', photo, h(a.dishSave));
r.post('/menu/:id/visible', h(a.dishVisible));
r.get('/stock', h(a.stockPage));
r.post('/stock', h(a.stockSave));
r.post('/stock/sold-out', h(a.soldOut));
r.post('/stock/copy', h(a.stockCopy));
r.get('/shopping', h(a.shopping));
r.post('/shopping/ingredient', h(a.ingredientSave));
r.post('/shopping/ingredient/remove', h(a.ingredientRemove));
r.post('/shopping/recipe', h(a.recipeSave));
r.get('/catering', h(a.cateringList));
r.get('/catering/:id', h(a.cateringOne));
r.post('/catering/:id', h(a.cateringUpdate));
r.post('/delivery/zone', h(a.zoneSave));
r.get('/customers', h(a.customers));
r.get('/discounts', h(a.discounts));
r.post('/discounts', h(a.discountAdd));
r.post('/discounts/toggle', h(a.discountToggle));
r.get('/reports', h(a.reports));
r.get('/reports.csv', h(a.reportCsv));
r.get('/settings', h(a.settingsPage));
r.post('/settings', h(a.settingsSave));
r.post('/settings/staff', h(a.userAdd));
r.post('/settings/staff/toggle', h(a.userToggle));
r.post('/settings/password', h(a.passwordChange));
r.post('/settings/reviews', h(a.reviewSave));

r.use((req, res) => res.status(404).page('admin/404', { title: 'Not found' }));
module.exports = r;
