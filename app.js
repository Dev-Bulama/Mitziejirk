'use strict';
const path = require('path');
const express = require('express');
const compression = require('compression');
const config = require('./config');
const security = require('./middleware/security');
const render = require('./middleware/render');
const settingsRepo = require('./repositories/settings');

const app = express();
app.set('trust proxy', config.trustProxy);
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.disable('x-powered-by');

app.use(security.headers);
if (config.staging) app.use((req, res, next) => { res.setHeader('X-Robots-Tag', 'noindex, nofollow'); next(); });
app.use(compression());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: config.production ? '30d' : 0, index: false }));
app.use('/uploads', express.static(config.uploadDir, { maxAge: '30d', index: false, setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox") }));
app.get('/healthz', (req, res, next) => require('./repositories/db').query('SELECT 1').then(() => res.send('ok')).catch(next));

app.use('/webhooks', require('./routes/webhooks')); // needs the raw body, so it comes before the parsers
app.use('/cron', require('./routes/cron'));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(require('./middleware/session'));
app.use(security.csrf);
app.use('/admin', require('./routes/admin'));
app.use(require('./routes/shop'));

app.use((req, res) => {
  if (!res.page) return res.sendStatus(404);
  return res.status(404).page('pages/404', { title: "Page not found | Mitzie's Jerk Kitchen", noindex: true });
});
app.use(async (err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  if (res.headersSent) return res.end();
  const message = err.expose && status < 500 ? err.message : null;
  if ((req.get('accept') || '').includes('application/json')) return res.status(status).json({ errors: { form: message || 'Something went wrong on our side. Please try again in a minute.' } });
  // A stand-alone page, so it still works when the database does not.
  let s = {};
  try { s = await settingsRepo.all(); } catch { for (const [k, d] of Object.entries(require('./config/defaults'))) s[k] = d.value; }
  return render('layout')(req, res, () => res.status(status).render('error', { message, s, status }, (e, html) => (e ? res.send('Something went wrong. Please call +1 289-681-6086.') : res.send(html))));
});

module.exports = app;
// Passenger (cPanel) loads this file itself, so check for its hook as well as a direct start.
if (require.main === module || typeof PhusionPassenger !== 'undefined') {
  const server = app.listen(config.port, () => console.log(`Listening on ${config.port}`));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}
