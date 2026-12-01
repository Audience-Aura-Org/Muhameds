'use strict';
// Draws the starter product illustrations. These contain no text, so Poppins stays the only typeface on the site.
const fs = require('node:fs');
const path = require('node:path');
const { products } = require('../src/seed-data');

const OUT = path.join(__dirname, '..', 'public', 'img', 'products');

const flame = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M0-62C10-40 26-28 26-8A26 26 0 0 1-26-8C-26-24-14-30-8-42-4-34-2-32 0-30 3-40 3-50 0-62Z" fill="#F08A3C"/>
  <path d="M0-26C6-18 12-14 12-5A12 12 0 0 1-12-5C-12-14-5-18 0-26Z" fill="#FFE2A8"/></g>`;

const label = (x, y, w, h, ink) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#FFFDF9"/>
  <rect x="${x + w * 0.2}" y="${y + h * 0.3}" width="${w * 0.6}" height="10" rx="5" fill="${ink}"/>
  <rect x="${x + w * 0.3}" y="${y + h * 0.58}" width="${w * 0.4}" height="7" rx="3.5" fill="${ink}" opacity=".45"/>`;

const shapes = {
  candle: (c) => `
    <rect x="262" y="300" width="276" height="300" rx="34" fill="#fff" opacity=".55"/>
    <rect x="276" y="350" width="248" height="236" rx="24" fill="${c}"/>
    <ellipse cx="400" cy="350" rx="124" ry="20" fill="${c}"/><ellipse cx="400" cy="350" rx="124" ry="20" fill="#fff" opacity=".18"/>
    <rect x="396" y="312" width="8" height="38" rx="3" fill="#3B2A22"/>${flame(400, 312, 0.8)}
    ${label(312, 420, 176, 100, c)}`,
  diffuser: (c) => `
    <g stroke="#9B7A55" stroke-width="7" stroke-linecap="round"><path d="M388 370 330 130"/><path d="M398 370 382 110"/><path d="M408 370 428 120"/><path d="M416 370 482 146"/></g>
    <rect x="360" y="330" width="80" height="60" rx="10" fill="#2A2230"/>
    <path d="M300 430Q300 380 360 380H440Q500 380 500 430V580Q500 610 470 610H330Q300 610 300 580Z" fill="${c}"/>
    <path d="M300 430Q300 380 360 380H390Q330 390 330 440V610Q300 610 300 580Z" fill="#fff" opacity=".2"/>
    ${label(330, 450, 140, 96, c)}`,
  mist: (c) => `
    <rect x="370" y="210" width="60" height="60" rx="10" fill="#2A2230"/><rect x="430" y="224" width="46" height="20" rx="6" fill="#2A2230"/>
    <g fill="${c}" opacity=".5"><circle cx="512" cy="220" r="8"/><circle cx="548" cy="196" r="6"/><circle cx="552" cy="240" r="6"/><circle cx="590" cy="216" r="4"/></g>
    <rect x="378" y="266" width="44" height="40" fill="#2A2230"/>
    <rect x="318" y="300" width="164" height="310" rx="30" fill="${c}"/><rect x="334" y="316" width="24" height="278" rx="12" fill="#fff" opacity=".22"/>
    ${label(338, 410, 124, 96, c)}`,
  care: (c) => `
    <rect x="240" y="400" width="320" height="170" rx="22" fill="${c}"/><rect x="240" y="530" width="320" height="40" rx="14" fill="#2A2230" opacity=".5"/>
    ${label(310, 430, 180, 76, c)}
    <g transform="rotate(-24 400 300)"><rect x="392" y="170" width="16" height="230" rx="6" fill="#E8C690"/><ellipse cx="400" cy="166" rx="15" ry="22" fill="#2A2230"/></g>
    ${flame(342, 196, 0.62)}`,
  gift: (c) => `
    <rect x="230" y="370" width="340" height="240" rx="20" fill="${c}"/><rect x="210" y="310" width="380" height="84" rx="16" fill="${c}"/><rect x="210" y="310" width="380" height="84" rx="16" fill="#fff" opacity=".16"/>
    <rect x="372" y="310" width="56" height="300" fill="#FFFDF9"/>
    <path d="M400 310C340 230 270 240 280 280 288 312 360 312 400 310ZM400 310C460 230 530 240 520 280 512 312 440 312 400 310Z" fill="#FFFDF9"/>`,
};

function draw(product) {
  const [main, tint] = product.colors;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" role="img" aria-hidden="true">
<rect width="800" height="800" fill="${tint}"/>
<circle cx="400" cy="400" r="290" fill="#fff" opacity=".5"/>
<ellipse cx="400" cy="622" rx="210" ry="20" fill="#1F1A24" opacity=".1"/>
${shapes[product.kind](main)}
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
for (const product of products) fs.writeFileSync(path.join(OUT, `${product.slug}.svg`), draw(product));
fs.writeFileSync(path.join(OUT, '..', 'placeholder.svg'), draw({ kind: 'candle', colors: ['#A99FB0', '#F1EDF3'] }));
console.log(`Wrote ${products.length} product images and a placeholder.`);
