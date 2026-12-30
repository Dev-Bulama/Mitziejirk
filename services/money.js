'use strict';
/** All money is integer cents. */
const format = (cents) => `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Parse what a person types ("14.99", "$1,200") into cents, or null. */
function parse(text) {
  const s = String(text === undefined || text === null ? '' : text).replace(/[$,\s]/g, '');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  const [d, c = ''] = s.split('.');
  return Number(d) * 100 + Number(c.padEnd(2, '0'));
}

/** amount x basis points, rounded half up. */
const percent = (cents, basisPoints) => Math.floor((cents * basisPoints + 5000) / 10000);

module.exports = { format, parse, percent };
