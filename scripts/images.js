'use strict';
// Turns assets-source/ into web images. Run before deployment, never on the server.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const root = path.join(__dirname, '..');
const src = path.join(root, 'assets-source', 'old-site');
const out = path.join(root, 'public', 'img');
const wa = (s) => `WhatsApp-Image-2026-02-05-at-${s}.jpeg`;
// [file, brightness]. Light exposure correction only.
const dishes = {
  'jerk-chicken': [wa('10.25.37-PM'), 1.06], 'jerk-pork': [wa('10.28.46-PM-1'), 1.08],
  oxtail: [wa('10.29.37-PM-1'), 1.04], 'curry-goat': [wa('10.29.37-PM-2'), 1.05],
  'curry-chicken': [wa('10.30.33-PM-1'), 1.03], 'fried-chicken': [wa('10.28.46-PM'), 1.03],
  'bbq-chicken': [wa('10.30.33-PM'), 1.05], 'jerk-chicken-roti': [wa('10.34.29-PM'), 1.03],
  'curry-chicken-roti': [wa('10.34.29-PM-1'), 1.0], 'chicken-soup': ['IMG_3770.jpeg', 1.04]
};

async function dish(key, [file, brightness]) {
  const input = path.join(src, file);
  const meta = await sharp(input).metadata();
  const h = Math.min(meta.height, Math.floor(meta.width * 5 / 4));
  const w = Math.floor(h * 4 / 5);
  const box = { left: Math.floor((meta.width - w) / 2), top: Math.floor((meta.height - h) / 2), width: w, height: h };
  for (const target of [400, 800, 1200]) {
    const width = Math.min(target, w); // never enlarge
    const pipe = () => sharp(input).extract(box).resize({ width }).modulate({ brightness });
    await pipe().webp({ quality: 74 }).toFile(path.join(out, 'dishes', `${key}-${target}.webp`));
    await pipe().jpeg({ quality: 76, mozjpeg: true }).toFile(path.join(out, 'dishes', `${key}-${target}.jpg`));
  }
}

async function brand() {
  const logo = path.join(root, 'assets-source', 'logo.jpg');
  const trimmed = await sharp(logo).trim({ background: '#ffffff', threshold: 12 }).toBuffer();
  await sharp(trimmed).png({ palette: true, colours: 128 }).toFile(path.join(out, 'logo.png'));
  await sharp(trimmed).resize({ width: 480 }).webp({ quality: 88 }).toFile(path.join(out, 'logo.webp'));
  // The red J of "JERK", lifted from the logo itself: keep only its red pixels, on white.
  const { data, info } = await sharp(logo).extract({ left: 742, top: 70, width: 134, height: 230 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 3) if (!(data[i] > 130 && data[i + 1] < 120 && data[i + 2] < 120)) data.fill(255, i, i + 3);
  const cut = await sharp(data, { raw: info }).png().toBuffer();
  const j = await sharp(await sharp(cut).trim({ threshold: 12 }).toBuffer())
    .extend({ top: 14, bottom: 14, left: 14, right: 14, background: '#ffffff' }).toBuffer();
  const square = (size) => sharp(j).resize({ width: size, height: size, fit: 'contain', background: '#ffffff' }).png();
  await square(32).toFile(path.join(out, 'favicon-32.png'));
  await square(180).toFile(path.join(out, 'icon-180.png'));
  await square(512).toFile(path.join(out, 'icon-512.png'));
  // Share image: jerk chicken with the logo on a white panel.
  const panel = await sharp({ create: { width: 520, height: 630, channels: 3, background: '#ffffff' } })
    .composite([{ input: await sharp(trimmed).resize({ width: 440 }).toBuffer(), gravity: 'centre' }]).png().toBuffer();
  const photo = await sharp(path.join(src, dishes['jerk-chicken'][0])).resize(680, 630, { fit: 'cover' }).toBuffer();
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#ffffff' } })
    .composite([{ input: panel, left: 0, top: 0 }, { input: photo, left: 520, top: 0 }])
    .jpeg({ quality: 80 }).toFile(path.join(out, 'share.jpg'));
}

(async () => {
  fs.mkdirSync(path.join(out, 'dishes'), { recursive: true });
  await Promise.all([brand(), ...Object.entries(dishes).map(([k, v]) => dish(k, v))]);
  const files = require.resolve('@fontsource-variable/archivo/package.json').replace('package.json', 'files/');
  fs.copyFileSync(`${files}archivo-latin-standard-normal.woff2`, path.join(root, 'public/fonts/archivo.woff2'));
  console.log('Images and font ready.');
})().catch((e) => { console.error(e); process.exit(1); });
