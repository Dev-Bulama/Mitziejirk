'use strict';
const express = require('express');
const shop = require('../controllers/shop');
const pages = require('../controllers/pages');
const render = require('../middleware/render');
const { load } = require('../middleware/shop');
const { limits } = require('../middleware/security');

// Express 4 does not catch rejected promises, so wrap every handler.
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const r = express.Router();
r.use(load, render('layout'));

r.get('/', h(shop.home));
r.get('/menu', shop.menuPage);
r.get('/menu/:slug', shop.dishPage);
r.post('/day', shop.setDay);
r.get('/cart', shop.cartPage);
r.post('/cart/add', shop.cartAdd);
r.post('/cart/update', shop.cartUpdate);
r.post('/cart/choices', shop.choices);
r.get('/checkout', h(shop.checkoutPage));
r.post('/checkout', limits.checkout, h(shop.checkout));
r.get('/order/:token', h(shop.findOrder), h(shop.orderPage));
r.get('/order/:token/calendar.ics', h(shop.findOrder), shop.calendarFile);
r.post('/order/:token/cancel', limits.checkout, h(shop.findOrder), h(shop.orderCancel));
r.post('/order/:token/test-payment', h(shop.findOrder), h(shop.fakePayment));
r.post('/order/:token/weekly', limits.checkout, h(shop.findOrder), h(shop.weeklyStart));
r.get('/weekly/:token', h(shop.weeklyPage));
r.post('/weekly/:token', limits.checkout, h(shop.weeklyChange));
r.get('/track', shop.trackPage);
r.post('/track', limits.track, h(shop.track));

r.get('/our-story', pages.story);
r.get('/gallery', pages.gallery);
r.get('/faq', pages.faq);
r.get('/delivery', pages.delivery);
r.get('/contact', (req, res) => pages.contactPage(req, res));
r.post('/contact', limits.forms, h(pages.contact));
r.get('/catering', (req, res) => pages.cateringPage(req, res));
r.post('/catering', limits.forms, h(pages.cateringSend));
r.get('/catering/:token', h(pages.cateringStatus));
r.post('/catering/:token/deposit', limits.checkout, h(pages.cateringDeposit));
r.get('/account', h(pages.account));
r.post('/account', limits.forms, h(pages.accountLink));
r.get('/account/open', pages.accountOpen);
r.post('/account/open', limits.login, h(pages.accountEnter));
r.post('/account/leave', pages.accountLeave);
r.post('/account/addresses/remove', h(pages.removeAddress));
r.post('/account/reorder', h(pages.reorder));
r.get('/unsubscribe/:token', h(pages.unsubscribe));
r.post('/unsubscribe/:token', h(pages.unsubscribe));
for (const slug of Object.keys(pages.LEGAL)) r.get(`/${slug}`, pages.legal(slug));
r.get('/sitemap.xml', pages.sitemap);
r.get('/robots.txt', pages.robots);

r.get('/food/:slug', pages.oldFood);
r.get('/food', (req, res) => res.redirect(301, '/menu'));
r.get('/gallery-grid-view', (req, res) => res.redirect(301, '/gallery'));
r.get('/contact-us', (req, res) => res.redirect(301, '/contact'));

module.exports = r;
