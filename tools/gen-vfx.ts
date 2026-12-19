// Cuts battle effects from LPC-style sheets (see tools/vfx.yaml) into strips in assets/vfx/.
// Usage: node tools/gen-vfx.ts [--preview]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { parse } from 'yaml';
import { ROOT } from './lib/data.ts';

interface Source { url: string; page: string; author: string; license: string; dir?: string }
interface EffectSpec { src: string; sheet?: string; grid?: number; frames?: number[]; cells?: [number, number][]; ms?: number; hue?: number }
const cfg = parse(readFileSync(join(ROOT, 'tools', 'vfx.yaml'), 'utf8')) as { sources: Record<string, Source>; effects: Record<string, EffectSpec> };
const CACHE = join(ROOT, '.cache', 'vfx');
const OUT = join(ROOT, 'assets', 'vfx');

function fetchSource(name: string, s: Source): string {
  const dir = join(CACHE, name);
  const file = join(dir, s.url.split('/').pop()!);
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('curl', ['-sSfL', '--max-time', '300', '-o', file, s.url], { stdio: 'inherit' });
    if (file.endsWith('.zip')) execFileSync('unzip', ['-q', '-o', file, '-d', dir], { stdio: 'inherit' });
  }
  return file.endsWith('.zip') ? join(dir, s.dir ?? '') : file;
}

interface Img { w: number; h: number; data: Uint8Array }
const load = (file: string): Img => {
  const p = PNG.sync.read(readFileSync(file));
  return { w: p.width, h: p.height, data: new Uint8Array(p.data) };
};

function cut(img: Img, x: number, y: number, size: number): Img {
  const out = new Uint8Array(size * size * 4);
  for (let yy = 0; yy < size; yy++)
    for (let xx = 0; xx < size; xx++) {
      const s = ((y + yy) * img.w + x + xx) * 4;
      out.set(img.data.subarray(s, s + 4), (yy * size + xx) * 4);
    }
  return { w: size, h: size, data: out };
}

function setHue(img: Img, hue: number) {
  for (let i = 0; i < img.data.length; i += 4) {
    if (!img.data[i + 3]) continue;
    const r = img.data[i] / 255, g = img.data[i + 1] / 255, b = img.data[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, h = hue / 360;
    const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    img.data[i] = Math.round(f(h + 1 / 3) * 255);
    img.data[i + 1] = Math.round(f(h) * 255);
    img.data[i + 2] = Math.round(f(h - 1 / 3) * 255);
  }
}

mkdirSync(OUT, { recursive: true });
const paths = Object.fromEntries(Object.entries(cfg.sources).map(([k, s]) => [k, fetchSource(k, s)]));
const manifest: Record<string, { file: string; w: number; h: number; frames: number; ms: number; anchor: [number, number] }> = {};
const strips: Img[] = [];
for (const [id, e] of Object.entries(cfg.effects)) {
  let frames: Img[];
  let size: number;
  if (e.cells) {
    const sheet = load(paths[e.src]);
    size = 32;
    frames = e.cells.map(([cx, cy]) => cut(sheet, cx * 32, cy * 32, 32));
  } else {
    const sheet = load(join(paths[e.src], e.sheet!));
    size = e.grid!;
    const cols = Math.floor(sheet.w / size), rows = Math.floor(sheet.h / size);
    const idx = e.frames ?? Array.from({ length: cols * rows }, (_, i) => i);
    frames = idx.map((i) => cut(sheet, (i % cols) * size, Math.floor(i / cols) * size, size));
  }
  if (e.hue !== undefined) frames.forEach((f) => setHue(f, e.hue!));
  // shared bounding box of all frames
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (const f of frames)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        if (f.data[(y * size + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const png = new PNG({ width: w * frames.length, height: h });
  frames.forEach((f, n) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const s = ((y + y0) * size + x + x0) * 4, d = (y * png.width + n * w + x) * 4;
        for (let k = 0; k < 4; k++) png.data[d + k] = f.data[s + k];
      }
  });
  writeFileSync(join(OUT, `${id}.png`), PNG.sync.write(png));
  manifest[id] = { file: `${id}.png`, w, h, frames: frames.length, ms: e.ms ?? 60, anchor: [size / 2 - x0, size / 2 - y0] };
  strips.push({ w: png.width, h: png.height, data: new Uint8Array(png.data) });
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ sources: cfg.sources, effects: manifest }, null, 1) + '\n');

if (process.argv.includes('--preview')) {
  const W = Math.max(...strips.map((s) => s.w)), H = strips.reduce((n, s) => n + s.h + 4, 0);
  const png = new PNG({ width: W, height: H });
  png.data.fill(0);
  for (let i = 0; i < png.data.length; i += 4) { png.data[i] = 40; png.data[i + 1] = 40; png.data[i + 2] = 48; png.data[i + 3] = 255; }
  let oy = 0;
  for (const s of strips) {
    for (let y = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++) {
        const a = s.data[(y * s.w + x) * 4 + 3] / 255;
        const d = ((oy + y) * W + x) * 4;
        for (let k = 0; k < 3; k++) png.data[d + k] = Math.round(png.data[d + k] * (1 - a) + s.data[(y * s.w + x) * 4 + k] * a);
      }
    oy += s.h + 4;
  }
  writeFileSync(join(ROOT, 'screenshots', 'vfx-preview.png'), PNG.sync.write(png));
}
console.log(`${Object.keys(manifest).length} Effekte erzeugt.`);
