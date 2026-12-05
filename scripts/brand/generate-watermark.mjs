#!/usr/bin/env node
// Video watermark "WWW.PAWELPERFECT.COM" (owner 2026-12-05; was "POLUTEK.COM"): the text burned into the top-right corner of every HLS rendition by the encoder
// (scripts/hls/encode-hls.mjs, docs/operations/VIDEO-PIPELINE.md "Znak wodny").
//
// This is NOT the frozen POLUTEK logo (docs/architecture/brand-and-ui.md): it is a separate plain text mark, drawn here as
// pure geometry (centre lines stroked with round caps and joins, so the letters are bold and rounded like the brand's
// Nunito-based wordmark) with no font, no <text> and no raster input, so it renders the same on every machine.
// White letters on a soft dark halo stay readable over bright and dark frames; the encoder sets the overall opacity.
//
// Run:  node scripts/brand/generate-watermark.mjs           -> writes scripts/hls/assets/watermark.svg and .png
//       node scripts/brand/generate-watermark.mjs --print   -> prints the SVG only
// The PNG is rendered with sharp (a dev dependency already in package.json) and committed: the encoder image only reads it.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Cap height 100 units; stroke (letter weight) and the halo around it. */
const CAP = 100;
const STROKE = 21; // ~ Nunito ExtraBold weight at this cap height
const HALO = 9; // dark rim on each side of a stroke, blurred
const BLUR = 6;
const GAP = 13; // space between the outer edges of neighbouring letters (a little open: it is read small)
const PAD = HALO + BLUR * 2; // room for the halo inside the image
const PNG_HEIGHT = 178; // one large raster (letters 122 px high); the encoder scales it down per rendition with lanczos

const h = STROKE / 2; // centre lines run h inside the glyph box, so the outer edges span 0..CAP
const top = h;
const bot = CAP - h;
const n = (v) => String(Math.round(v * 100) / 100);

/**
 * Letters as centre-line paths in a box of `width` outer units (x = 0 is the left outer edge).
 * Shapes follow a rounded geometric sans: round O/C, P bowl of half the cap height, U with a full round bottom.
 */
const LETTERS = {
  P: { width: 66, d: () => { const r = 23; const cx = 66 - h - r; return `M${n(h)} ${n(bot)}V${n(top)}H${n(cx)}A${r} ${r} 0 0 1 ${n(cx)} ${n(top + 2 * r)}H${n(h)}`; } },
  O: { width: 94, d: () => { const rx = 47 - h, ry = 50 - h; return `M${n(47 - rx)} 50A${n(rx)} ${n(ry)} 0 1 1 ${n(47 + rx)} 50A${n(rx)} ${n(ry)} 0 1 1 ${n(47 - rx)} 50Z`; } },
  L: { width: 62, d: () => `M${n(h)} ${n(top)}V${n(bot)}H${n(62 - h)}` },
  U: { width: 78, d: () => { const r = (78 - 2 * h) / 2; return `M${n(h)} ${n(top)}V${n(bot - r)}A${n(r)} ${n(r)} 0 0 0 ${n(78 - h)} ${n(bot - r)}V${n(top)}`; } },
  T: { width: 72, d: () => `M${n(h)} ${n(top)}H${n(72 - h)}M36 ${n(top)}V${n(bot)}` },
  E: { width: 62, d: () => `M${n(62 - h)} ${n(top)}H${n(h)}V${n(bot)}H${n(62 - h)}M${n(h)} 50H${n(56 - h)}` },
  K: { width: 70, d: () => `M${n(h)} ${n(top)}V${n(bot)}M${n(70 - h)} ${n(top)}L${n(h + 4)} 57M${n(32)} 44L${n(70 - h)} ${n(bot)}` },
  ".": { width: 24, dot: true },
  C: {
    width: 84,
    d: () => {
      const cx = 47, rx = 47 - h, ry = 50 - h, a = (48 * Math.PI) / 180;
      const x = cx + rx * Math.cos(a), y1 = 50 - ry * Math.sin(a), y2 = 50 + ry * Math.sin(a);
      return `M${n(x)} ${n(y1)}A${n(rx)} ${n(ry)} 0 1 0 ${n(x)} ${n(y2)}`;
    },
  },
  W: { width: 116, d: () => `M${n(h)} ${n(top)}L${n(30)} ${n(bot)}L58 ${n(top + 4)}L${n(86)} ${n(bot)}L${n(116 - h)} ${n(top)}` },
  A: {
    width: 84,
    d: () => {
      const legX = (y) => h + ((42 - h) * (bot - y)) / (bot - top); // left leg x at height y (the right one mirrors it)
      return `M${n(h)} ${n(bot)}L42 ${n(top)}L${n(84 - h)} ${n(bot)}M${n(legX(68))} 68H${n(84 - legX(68))}`;
    },
  },
  R: { width: 70, d: () => { const r = 23; const cx = 66 - h - r; return `M${n(h)} ${n(bot)}V${n(top)}H${n(cx)}A${r} ${r} 0 0 1 ${n(cx)} ${n(top + 2 * r)}H${n(h)}M${n(cx - 4)} ${n(top + 2 * r)}L${n(70 - h)} ${n(bot)}`; } },
  F: { width: 58, d: () => `M${n(58 - h)} ${n(top)}H${n(h)}V${n(bot)}M${n(h)} 50H${n(52 - h)}` },
  M: { width: 92, d: () => `M${n(h)} ${n(bot)}V${n(top)}L46 64L${n(92 - h)} ${n(top)}V${n(bot)}` },
};

const TEXT = "WWW.PAWELPERFECT.COM";

export function buildWatermarkSvg() {
  let x = PAD;
  const strokes = [];
  const dots = [];
  for (const [i, ch] of [...TEXT].entries()) {
    const L = LETTERS[ch];
    if (!L) throw new Error(`No glyph for ${ch}`);
    // the dot sits closer to its neighbours than letters do to each other
    const gap = i === 0 ? 0 : ch === "." || TEXT[i - 1] === "." ? GAP * 0.55 : GAP;
    x += gap;
    if (L.dot) dots.push(`<circle cx="${n(x + L.width / 2)}" cy="${n(CAP + PAD - STROKE * 0.6)}" r="${n(STROKE * 0.6)}"/>`);
    else strokes.push(`<path transform="translate(${n(x)} ${PAD})" d="${L.d()}"/>`);
    x += L.width;
  }
  const width = Math.ceil(x + PAD);
  const height = CAP + 2 * PAD;
  const glyphs = `${strokes.join("")}`;
  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
<title>${TEXT}</title>
<defs><filter id="halo" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="${BLUR}"/></filter></defs>
<g filter="url(#halo)" fill="none" stroke="#000814" stroke-opacity="0.62" stroke-width="${STROKE + 2 * HALO}" stroke-linecap="round" stroke-linejoin="round">${glyphs}<g fill="#000814" fill-opacity="0.62" stroke="none">${dots.map((d) => d.replace(/r="([\d.]+)"/, (_, r) => `r="${n(Number(r) + HALO)}"`)).join("")}</g></g>
<g fill="none" stroke="#ffffff" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round">${glyphs}</g>
<g fill="#ffffff">${dots.join("")}</g>
</svg>
`,
  };
}

async function main() {
  const { svg, width, height } = buildWatermarkSvg();
  if (process.argv.includes("--print")) {
    process.stdout.write(svg);
    return;
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(here, "../hls/assets");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "watermark.svg"), svg);
  const { default: sharp } = await import("sharp");
  const density = Math.round((72 * PNG_HEIGHT) / height);
  const png = await sharp(Buffer.from(svg), { density }).resize({ height: PNG_HEIGHT }).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(path.join(outDir, "watermark.png"), png);
  const meta = await sharp(png).metadata();
  console.log(`svg ${width}x${height} units, png ${meta.width}x${meta.height} -> ${path.relative(process.cwd(), outDir)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
