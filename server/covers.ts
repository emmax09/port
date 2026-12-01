// Branded images (1200 × 630) for articles that arrive without a cover, drawn as SVG in the
// site's colours and font and saved as PNG. Two versions are made:
//  - artwork with no words, used as the cover on the site (the blog lays the title over covers);
//  - a banner with the title on it, used as the preview when the article is shared.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const FONT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'assets/fonts');
const FONTS = ['Barlow-Bold.ttf', 'Barlow-SemiBold.ttf', 'Barlow-Medium.ttf'].map((file) => resolve(FONT_DIR, file));
const W = 1200; const H = 630;
const INK = '#f5f3f2'; const MUTED = '#a39c9e'; const RED = '#d6423b'; const BG = '#120f12'; const LINE = '#2c272b';
const KIND_LABEL: Record<string, string> = { news: 'News', tutorial: 'Tutorial', 'how-to': 'How-to', tips: 'Tips & tricks', explainer: 'Explainer' };

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Rough advance widths for Barlow Bold, as a share of the font size. Good enough to wrap a headline.
const widthOf = (text: string) => [...text].reduce((sum, char) => sum + (/[ilI.,:;'’!|]/.test(char) ? 0.28 : /[mwMW@]/.test(char) ? 0.86 : /[A-Z0-9]/.test(char) ? 0.62 : char === ' ' ? 0.24 : 0.53), 0);

function wrap(title: string, size: number, maxWidth: number) {
  const lines: string[] = []; let line = '';
  for (const word of title.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && widthOf(next) * size > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** The largest headline size that fits the space in four lines or fewer. */
function fitTitle(title: string, maxWidth: number) {
  for (const size of [76, 68, 60, 54, 48, 42]) { const lines = wrap(title, size, maxWidth); if (lines.length <= 4 && lines.every((item) => widthOf(item) * size <= maxWidth + size)) return { size, lines }; }
  const lines = wrap(title, 42, maxWidth).slice(0, 4);
  lines[3] = `${lines[3].replace(/\s+\S*$/, '')}…`;
  return { size: 42, lines };
}

// Four background decorations; the article title picks one, so banners differ but stay on brand.
function decoration(seed: number, x = 930) {
  const y = 300;
  switch (seed % 4) {
    case 0: // the brand arc with the code mark
      return `<g transform="translate(${x - 190} ${y - 200}) scale(9.6)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M32 7C21 1 11 4 6 13 1 22 4 34 13 38c7 4 14 1 19-3" stroke="${RED}" stroke-width="6.4" opacity=".92"/><path d="m21 16-6 5 6 5m4 1 4-12" stroke="${INK}" stroke-width="2.8" opacity=".9"/></g>`;
    case 1: // concentric rings
      return [250, 190, 130, 70].map((radius, index) => `<circle cx="${x + 40}" cy="${y}" r="${radius}" fill="${index === 3 ? RED : 'none'}" stroke="${index % 2 ? RED : '#4a4046'}" stroke-width="${index === 1 ? 3 : 1.5}" opacity="${index === 3 ? 0.92 : 0.8}"/>`).join('');
    case 2: // stacked "windows", like a browser
      return [0, 1, 2].map((index) => `<g transform="translate(${x - 190 + index * 46} ${y - 190 + index * 52})"><rect width="330" height="220" rx="16" fill="${index === 2 ? '#1d191c' : BG}" stroke="${index === 2 ? RED : '#4a4046'}" stroke-width="${index === 2 ? 2.5 : 1.5}"/><circle cx="26" cy="26" r="6" fill="${RED}"/><circle cx="48" cy="26" r="6" fill="#4a4046"/><circle cx="70" cy="26" r="6" fill="#4a4046"/><path d="M0 50h330" stroke="${index === 2 ? RED : '#4a4046'}" stroke-width="1.5"/>${index === 2 ? `<rect x="26" y="78" width="180" height="14" rx="7" fill="${INK}" opacity=".85"/><rect x="26" y="108" width="250" height="10" rx="5" fill="#4a4046"/><rect x="26" y="130" width="210" height="10" rx="5" fill="#4a4046"/><rect x="26" y="166" width="96" height="30" rx="8" fill="${RED}"/>` : ''}</g>`).join('');
    default: // angle brackets
      return `<g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="34"><path d="M${x - 60} ${y - 170} ${x - 210} ${y} ${x - 60} ${y + 170}" stroke="${RED}"/><path d="M${x + 150} ${y - 170} ${x + 300} ${y} ${x + 150} ${y + 170}" stroke="${RED}" opacity=".55"/><path d="M${x + 95} ${y - 210} ${x - 5} ${y + 210}" stroke="${INK}" opacity=".9"/></g>`;
  }
}

type CoverInput = { title: string; category?: string; kind?: string; brand?: string; domain?: string; art?: boolean; overlay?: boolean; label?: string };

export function coverSvg({ title, category = '', kind = '', brand = 'codecSTUDIO', domain = '', art = false, overlay = false }: CoverInput) {
  const seed = createHash('sha256').update(title).digest()[0];
  if (art) {
    // No words: the same backdrop with the decoration nearer the middle and a few quiet marks to balance it.
    const marks = [[150, 150], [270, 470], [420, 250], [120, 380]].map(([px, py], index) => index % 2
      ? `<circle cx="${px}" cy="${py}" r="${5 + (seed + index) % 4}" fill="${RED}" opacity=".7"/>`
      : `<path d="M${px - 12} ${py}h24M${px} ${py - 12}v24" stroke="#5a4f55" stroke-width="3" stroke-linecap="round"/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glow" cx="66%" cy="48%" r="58%"><stop offset="0" stop-color="${RED}" stop-opacity=".4"/><stop offset="1" stop-color="${RED}" stop-opacity="0"/></radialGradient>
    <pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M60 0H0v60" fill="none" stroke="${LINE}" stroke-width="1"/></pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <rect width="${W}" height="${H}" fill="url(#grid)" opacity=".8"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  ${marks}
  ${decoration(seed, 800)}
</svg>`;
  }
  const { size, lines } = fitTitle(title.trim(), 640);
  const lineHeight = Math.round(size * 1.1);
  const blockHeight = lines.length * lineHeight;
  const top = Math.round((H - blockHeight) / 2) + 6;
  const label = [KIND_LABEL[kind] || '', category].filter(Boolean).filter((item, index, list) => list.findIndex((other) => other.toLowerCase() === item.toLowerCase()) === index).join('  ·  ').toUpperCase().slice(0, 44);
  const pillWidth = Math.round(widthOf(label) * 19 * 1.16) + 44;
  const head = brand.match(/^([a-z]+)([A-Z].*)$/) || ['', brand, ''];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glow" cx="78%" cy="46%" r="52%"><stop offset="0" stop-color="${RED}" stop-opacity=".34"/><stop offset="1" stop-color="${RED}" stop-opacity="0"/></radialGradient>
    <linearGradient id="fade" x1="0" x2="1"><stop offset="0" stop-color="${BG}"/><stop offset=".56" stop-color="${BG}"/><stop offset=".74" stop-color="${BG}" stop-opacity="0"/></linearGradient>
    <pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse"><path d="M60 0H0v60" fill="none" stroke="${LINE}" stroke-width="1"/></pattern>
    <linearGradient id="veil" x1="0" x2="1"><stop offset="0" stop-color="${BG}" stop-opacity=".96"/><stop offset=".5" stop-color="${BG}" stop-opacity=".9"/><stop offset=".72" stop-color="${BG}" stop-opacity=".35"/><stop offset=".88" stop-color="${BG}" stop-opacity="0"/></linearGradient>
  </defs>
  ${overlay ? `<rect width="${W}" height="${H}" fill="url(#veil)"/>` : `<rect width="${W}" height="${H}" fill="${BG}"/>
  <rect width="${W}" height="${H}" fill="url(#grid)" opacity=".7"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  ${decoration(seed)}
  <rect width="${W}" height="${H}" fill="url(#fade)"/>`}
  <rect x="0" y="0" width="${W}" height="8" fill="${RED}"/>
  ${label ? `<rect x="72" y="${top - 78}" width="${pillWidth}" height="42" rx="21" fill="none" stroke="${RED}" stroke-width="2"/><text x="94" y="${top - 50}" font-family="Barlow" font-weight="600" font-size="19" letter-spacing="2.2" fill="${RED}">${esc(label)}</text>` : ''}
  ${lines.map((line, index) => `<text x="72" y="${top + size * 0.82 + index * lineHeight}" font-family="Barlow" font-weight="700" font-size="${size}" letter-spacing="${(-size * 0.022).toFixed(1)}" fill="${INK}">${esc(line)}</text>`).join('\n  ')}
  <g transform="translate(72 ${H - 84})">
    <g transform="scale(1.08)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M32 7C21 1 11 4 6 13 1 22 4 34 13 38c7 4 14 1 19-3" stroke="${RED}" stroke-width="6.4"/><path d="m21 16-6 5 6 5m4 1 4-12" stroke="${INK}" stroke-width="2.8"/></g>
    <text x="56" y="31" font-family="Barlow" font-weight="600" font-size="27" fill="${INK}">${esc(head[1])}<tspan font-weight="700" fill="${RED}">${esc(head[2])}</tspan></text>
  </g>
  <text x="${W - 72}" y="${H - 53}" text-anchor="end" font-family="Barlow" font-weight="500" font-size="19" letter-spacing="2" fill="${MUTED}">${esc(domain.toUpperCase().slice(0, 40))}</text>
</svg>`;
}

export function renderCover(input: CoverInput) {
  const image = new Resvg(coverSvg(input), { fitTo: { mode: 'width', value: W }, font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Barlow' } });
  return Buffer.from(image.render().asPng());
}

function save(input: CoverInput) {
  const directory = resolve(process.env.UPLOAD_DIR || 'uploads');
  mkdirSync(directory, { recursive: true });
  const filename = `${randomUUID()}.png`;
  writeFileSync(resolve(directory, filename), renderCover(input), { flag: 'wx', mode: 0o644 });
  return `/uploads/${filename}`;
}

/** Draws both images and saves them with the other uploads. Returns empty addresses if they could not be made. */
export function createCovers(input: CoverInput) {
  try { return { cover: save({ ...input, art: true }), social: save({ ...input, art: false }) }; }
  catch (error) { console.error('Cover images could not be generated:', error); return { cover: '', social: '' }; }
}

/** A small inscription for the top-right corner of a cover: a red tick and a few words in the site's type. */
function inscriptionSvg(label: string) {
  const text = label.toUpperCase().replace(/[|<>]/g, '').slice(0, 36).trim();
  if (!text) return '';
  const size = 28; const spacing = 3.6;
  const width = Math.round(widthOf(text) * size * 1.12 + text.length * spacing);
  const right = 1600 - 64; const y = 172; const box = width + 74;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <rect x="${right - box}" y="${y - 35}" width="${box}" height="54" rx="27" fill="${BG}" fill-opacity=".72" stroke="#ffffff" stroke-opacity=".14"/>
  <rect x="${right - box + 22}" y="${y - 15}" width="18" height="12" rx="2" fill="${RED}"/>
  <text x="${right - 24}" y="${y}" text-anchor="end" font-family="Barlow" font-weight="600" font-size="${size}" letter-spacing="${spacing}" fill="${INK}">${esc(text)}</text>
</svg>`;
}
const toPng = (svg: string, width: number) => Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Barlow' } }).render().asPng());

/**
 * Turns artwork made for an article into its two finished images: the cover for the site (the
 * artwork with a small inscription) and the sharing banner (the artwork behind the title, set in
 * the site's own type so the words are always crisp and spelled right).
 */
export async function composeCovers(bytes: Buffer, input: CoverInput) {
  const mark = inscriptionSvg(input.label || '');
  const cover = await sharp(bytes).rotate().resize(1600, 900, { fit: 'cover', position: 'centre' })
    .composite(mark ? [{ input: toPng(mark, 1600) }] : []).webp({ quality: 86 }).toBuffer();
  const social = await sharp(bytes).rotate().resize(W, H, { fit: 'cover', position: 'centre' })
    .composite([{ input: toPng(coverSvg({ ...input, art: false, overlay: true }), W) }]).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
  return { cover, social };
}
