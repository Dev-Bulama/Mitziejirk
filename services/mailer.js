'use strict';
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const config = require('../config');

const transport = config.smtp.host
  ? nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465, auth: { user: config.smtp.user, pass: config.smtp.pass } })
  : null;

async function send({ to, subject, html, text, headers }) {
  if (transport) return transport.sendMail({ from: config.smtp.from, to, subject, html, text, headers });
  if (config.production) throw new Error('Email is not set up. Add the SMTP settings.');
  fs.mkdirSync(config.outboxDir, { recursive: true }); // development: read emails in storage/outbox
  fs.writeFileSync(path.join(config.outboxDir, `${Date.now()}-${subject.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.html`), html);
}
module.exports = { send };
