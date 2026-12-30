'use strict';
const { pool } = require('../../repositories/db');
require('../../services/jobs')['cook-sheet']().then((m) => { console.log(m); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
