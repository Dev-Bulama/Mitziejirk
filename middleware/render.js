'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const sched = require('../services/scheduling');
const money = require('../services/money');
const icon = require('../services/icons');
const faq = require('../config/faq');

const pub = path.join(__dirname, '..', 'public');
const versions = {};
function asset(file) {
  if (!versions[file] || !config.production) {
    const hash = crypto.createHash('md5').update(fs.readFileSync(path.join(pub, file))).digest('hex').slice(0, 8);
    versions[file] = `/${file}?v=${hash}`;
  }
  return versions[file];
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Responsive dish photo. Seed photos have five sizes; admin uploads carry their own list of widths. */
function photo(p, { sizes = '100vw', cls = '', eager = false } = {}) {
  if (!p.image_key) return `<div class="${cls} photo-empty" role="img" aria-label="No photo of ${esc(p.name)} yet"></div>`;
  const uploaded = p.image_key.startsWith('u/');
  const base = uploaded ? `/uploads/${p.image_key.slice(2)}` : `/img/dishes/${p.image_key}`;
  const load = eager ? 'fetchpriority="high"' : 'loading="lazy"';
  if (/\.\w+$/.test(base)) return `<img src="${esc(base)}" alt="${esc(p.image_alt)}" class="${cls}" width="800" height="1000" ${load}>`;
  const set = (ext) => [280, 400, 600, 800, 1200].map((w) => `${esc(base)}-${w}.${ext} ${w}w`).join(', ');
  return `<picture><source type="image/webp" srcset="${set('webp')}" sizes="${sizes}"><img src="${esc(base)}-800.jpg" srcset="${set('jpg')}" sizes="${sizes}" alt="${esc(p.image_alt)}" class="${cls}" width="800" height="1000" ${load} decoding="async"></picture>`;
}

/** res.page(view, data): render a view inside a layout. */
module.exports = (layout) => (req, res, next) => {
  Object.assign(res.locals, { sched, money, icon, asset, photo, siteUrl: config.siteUrl, faqs: faq, csrfField: `<input type="hidden" name="_csrf" value="${res.locals.csrf || ''}">`, flash: res.locals.flash || [] });
  res.page = (view, data = {}) => {
    const title = data.title || "Mitzie's Jerk Kitchen";
    res.render(view, { ...data, title }, (err, body) => {
      if (err) return next(err);
      return res.render(layout, { ...data, title, body });
    });
  };
  next();
};
