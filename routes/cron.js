'use strict';
const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const jobs = require('../services/jobs');

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
const r = express.Router();
/** For hosts whose cron can only call a web address: /cron/expire-holds?key=CRON_SECRET */
r.all('/:job', async (req, res) => {
  const key = req.get('x-cron-key') || req.query.key || '';
  if (!crypto.timingSafeEqual(digest(key), digest(config.cronSecret))) return res.sendStatus(403);
  if (!Object.hasOwn(jobs, req.params.job)) return res.sendStatus(404);
  try { return res.type('text').send(await jobs[req.params.job]()); } catch (err) { console.error(err); return res.status(500).send('Failed'); }
});
module.exports = r;
