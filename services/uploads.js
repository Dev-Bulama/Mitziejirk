'use strict';
/** Dish photos uploaded in the admin. Checked by content, never by file name, and re-encoded when possible. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { uploadDir } = require('../config');

const kind = (b) => {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
};

async function savePhoto(buffer) {
  const ext = kind(buffer);
  if (!ext) throw Object.assign(new Error('Please choose a JPEG, PNG or WebP photo.'), { friendly: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  const name = crypto.randomBytes(12).toString('hex');
  let sharp;
  try { sharp = require('sharp'); } catch { sharp = null; } // some hosts cannot load it
  if (!sharp) { fs.writeFileSync(path.join(uploadDir, `${name}.${ext}`), buffer); return `u/${name}.${ext}`; }
  try {
    for (const w of [280, 400, 600, 800, 1200]) {
      const pipe = () => sharp(buffer, { limitInputPixels: 60e6 }).rotate().resize({ width: w, height: Math.round(w * 1.25), fit: 'cover', withoutEnlargement: true });
      await pipe().webp({ quality: 68 }).toFile(path.join(uploadDir, `${name}-${w}.webp`));
      await pipe().jpeg({ quality: 76 }).toFile(path.join(uploadDir, `${name}-${w}.jpg`));
    }
  } catch { throw Object.assign(new Error('That photo could not be read. Please try another.'), { friendly: true }); }
  return `u/${name}`;
}
module.exports = { savePhoto, kind };
