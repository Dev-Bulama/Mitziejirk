'use strict';
/** Canadian postal codes, and matching them to delivery zones. */
const normalise = (raw) => {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3)}` : null;
};
const zoneFor = (postal, zones) => {
  const code = normalise(postal);
  if (!code) return null;
  return zones.find((z) => z.is_active && z.prefixes.split(/[\s,]+/).filter(Boolean)
    .some((p) => code.startsWith(p.toUpperCase()))) || null;
};
module.exports = { normalise, zoneFor };
