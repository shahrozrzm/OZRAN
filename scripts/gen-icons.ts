/**
 * Renders the PWA / home-screen icons from the brand mark with Playwright's Chromium (no image library needed).
 * Output goes to public/icons/. Re-run after changing the logo: npx tsx scripts/gen-icons.ts
 *
 *  - icon-{192,512}.png       "any" purpose: the rounded tile, transparent corners
 *  - maskable-{192,512}.png   "maskable": full-bleed background, mark inside the 80% safe zone (Android adaptive icons)
 *  - apple-touch-icon.png     180×180 full-bleed square (iOS applies its own rounding; transparency would turn black)
 *  - favicon-32.png           small fallback for browsers that ignore SVG favicons
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BG = "#07080a";
const GRADIENT = `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9c7b45"/><stop offset=".5" stop-color="#f1dfb6"/><stop offset="1" stop-color="#d1b07a"/></linearGradient>`;
const MARK = `<path d="M32 10 51 21v22L32 54 13 43V21z" fill="none" stroke="url(#g)" stroke-width="3.5" stroke-linejoin="round"/><path d="M32 22 41.5 27.5v9L32 42l-9.5-5.5v-9z" fill="url(#g)"/>`;

/** Rounded tile, same as public/icon.svg. */
const tile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${GRADIENT}</defs><rect width="64" height="64" rx="14" fill="${BG}"/>${MARK}</svg>`;
/** Full-bleed square with the mark scaled into the centre. `scale` keeps it inside the platform's safe zone. */
const square = (scale: number) => {
  const offset = (64 - 64 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${GRADIENT}</defs><rect width="64" height="64" fill="${BG}"/><g transform="translate(${offset} ${offset}) scale(${scale})">${MARK}</g></svg>`;
};

const OUT = path.resolve(import.meta.dirname, "../public/icons");
const JOBS: { file: string; size: number; svg: string; transparent?: boolean }[] = [
  { file: "icon-192.png", size: 192, svg: tile, transparent: true },
  { file: "icon-512.png", size: 512, svg: tile, transparent: true },
  // Maskable safe zone is a circle of radius 40% of the icon; the hexagon (≈68% of the tile) at 0.78 fits inside it.
  { file: "maskable-192.png", size: 192, svg: square(0.78) },
  { file: "maskable-512.png", size: 512, svg: square(0.78) },
  { file: "apple-touch-icon.png", size: 180, svg: square(0.9) },
  { file: "favicon-32.png", size: 32, svg: tile, transparent: true },
];

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const j of JOBS) {
    const page = await browser.newPage({ viewport: { width: j.size, height: j.size }, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:transparent">${j.svg.replace("<svg ", `<svg width="${j.size}" height="${j.size}" `)}</body></html>`);
    await page.screenshot({ path: path.join(OUT, j.file), omitBackground: !!j.transparent, clip: { x: 0, y: 0, width: j.size, height: j.size } });
    await page.close();
    console.log("wrote", j.file);
  }
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
