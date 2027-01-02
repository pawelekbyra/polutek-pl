#!/usr/bin/env node
/**
 * Generuje logo/favicony marki "Support" z liter logo strony (polutek-wordmark-blue-paths.ts) i znaku okularow (public/logo-glasses.svg).
 * Wyniki sa w assets/ i sa commitowane; deploy.mjs nie wymaga sharp.
 *   node workers/support-brand/gen-assets.mjs        (wymaga `npm i` w repo: sharp)
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(await readFile(path.join(here, 'brand.config.json'), 'utf8'));
const src = await readFile(path.join(here, '../../public/logo-glasses.svg'), 'utf8');
const inner = src.replace(/<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '').replace('</svg>', '').trim();
const recolor = (s, dark, light) => s.replace(/#272727|#292929/g, dark).replace(/#FEFEFE/gi, light);
const GW = 2048, GH = 506;
const label = cfg.shortName.replace(/^Polutek\s*/, '') || 'Support';

// Logo poziome: litery POLUTEK z gornego paska strony + napis (napis jako tekst systemowy: <img> nie laduje fontow webowych).
const paths = await readFile(path.join(here, '../../app/components/brand/polutek-wordmark-blue-paths.ts'), 'utf8');
const pick = (name) => paths.match(new RegExp(`${name} =\\s*"([^"]+)"`))[1];
const [, , ww, wh] = pick('WORDMARK_BLUE_VIEWBOX').split(' ').map(Number);
const h = 27, scale = h / wh, tw0 = Math.round(ww * scale);
const logo = (ink, accent) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tw0 + 134} 48" width="${tw0 + 134}" height="48">
<path transform="translate(0,10) scale(${scale.toFixed(5)})" fill="${ink}" d="${pick('WORDMARK_BLUE_PATH')}"/>
<text x="${tw0 + 13}" y="36" font-family="Geist, 'Segoe UI', system-ui, -apple-system, Arial, sans-serif" font-size="32" font-weight="600" letter-spacing="-0.5" fill="${accent}">${label}</text>
</svg>
`;
await writeFile(path.join(here, 'assets/logo.svg'), logo(pick('WORDMARK_BLUE_INK'), cfg.accent));
await writeFile(path.join(here, 'assets/logo-dark.svg'), logo('#f5f5f5', '#7aa2ff'));

// Znaczek kwadratowy: niebieski kafelek z bialymi okularami.
const pad = 96, tw = 512 - 2 * pad, ts = tw / GW, ty = (512 - GH * ts) / 2;
const thumb = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<rect width="512" height="512" rx="112" fill="${cfg.accent}"/>
<g transform="translate(${pad},${ty.toFixed(2)}) scale(${ts.toFixed(5)})">${recolor(inner, '#ffffff', cfg.accent)}</g>
</svg>
`;
await writeFile(path.join(here, 'assets/logo-thumbnail.svg'), thumb);
for (const n of [32, 96, 180, 192, 512]) {
  await sharp(Buffer.from(thumb)).resize(n, n).png().toFile(path.join(here, `assets/icon-${n}.png`));
}
console.log('assets ok');

// Kopie do nadpisania plikow statycznych panelu (montowane woluminem, zob. docker-compose.yml).
import { copyFile, mkdir } from 'node:fs/promises';
const pub = path.join(here, '../../deploy/serwerek/support/overrides/public');
await mkdir(path.join(pub, 'brand-assets'), { recursive: true });
await copyFile(path.join(here, 'assets/logo.svg'), path.join(pub, 'brand-assets/logo.svg'));
await copyFile(path.join(here, 'assets/logo-dark.svg'), path.join(pub, 'brand-assets/logo_dark.svg'));
await copyFile(path.join(here, 'assets/logo-thumbnail.svg'), path.join(pub, 'brand-assets/logo_thumbnail.svg'));
await copyFile(path.join(here, 'assets/icon-192.png'), path.join(pub, 'android-icon-192x192.png'));
await writeFile(path.join(pub, 'manifest.json'), JSON.stringify({
  name: cfg.name, short_name: cfg.shortName, start_url: '/app/', display: 'standalone',
  background_color: '#f0f3f8', theme_color: cfg.accent,
  icons: [{ src: '/pp-support/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/pp-support/icon-512.png', sizes: '512x512', type: 'image/png' }],
}, null, 2) + '\n');
console.log('overrides/public ok');
