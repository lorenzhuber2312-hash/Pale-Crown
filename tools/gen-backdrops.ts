// Builds scene backdrops from the CraftPix battleground layers (see tools/backdrops.yaml).
// Usage: node tools/gen-backdrops.ts [--preview]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { parse } from 'yaml';
import { ROOT } from './lib/data.ts';

interface Where { hue?: [number, number]; minSat?: number; maxSat?: number; minLight?: number; maxLight?: number }
type GradeOp =
  | { op: 'hsl'; where?: Where; setHue?: number; hueShift?: number; sat?: number; satAdd?: number; light?: number; lightAdd?: number }
  | { op: 'ramp'; where?: Where; colors: string[] };
interface LayerSpec { src: string; grade?: string; fx?: string }
interface Config {
  source: { url: string; author: string; page: string; license: string; variant: string; scale: number };
  grades: Record<string, GradeOp[]>;
  scenes: Record<string, { stage: { x: number }; layers: LayerSpec[] }>;
}

const W = 480, H = 270;
const CACHE = join(ROOT, '.cache', 'craftpix');
const OUT = join(ROOT, 'assets', 'backdrops');
const cfg = parse(readFileSync(join(ROOT, 'tools', 'backdrops.yaml'), 'utf8')) as Config;

function ensureSource(): string {
  const dir = join(CACHE, 'battlegrounds');
  if (existsSync(join(dir, 'PNG'))) return dir;
  mkdirSync(CACHE, { recursive: true });
  const zip = join(CACHE, 'battlegrounds.zip');
  execFileSync('curl', ['-sSfL', '--max-time', '300', '-o', zip, cfg.source.url], { stdio: 'inherit' });
  execFileSync('unzip', ['-q', '-o', zip, '-d', dir], { stdio: 'inherit' });
  return dir;
}

/** Loads a layer and reduces it to native resolution (every block of scale×scale is one pixel). */
function loadLayer(dir: string, src: string): Float32Array {
  const [n, name] = src.split('/');
  const png = PNG.sync.read(readFileSync(join(dir, 'PNG', `Battleground${n}`, cfg.source.variant, `${name}.png`)));
  const s = cfg.source.scale;
  if (png.width !== W * s || png.height !== H * s) throw new Error(`${src}: unexpected size ${png.width}×${png.height}`);
  const out = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = ((y * s + 1) * png.width + x * s + 1) * 4; // sample inside the block, away from edges
      const o = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) out[o + k] = png.data[i + k];
    }
  return out;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

const hex = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];

function matches(w: Where | undefined, h: number, s: number, l: number): boolean {
  if (!w) return true;
  if (w.hue) {
    const [a, b] = w.hue;
    if (a <= b ? h < a || h > b : h < a && h > b) return false;
  }
  if (w.minSat !== undefined && s < w.minSat) return false;
  if (w.maxSat !== undefined && s > w.maxSat) return false;
  if (w.minLight !== undefined && l < w.minLight) return false;
  if (w.maxLight !== undefined && l > w.maxLight) return false;
  return true;
}

/** Applies a grade. Ramps use the layer's own lightness range so the whole gradient is used. */
function grade(px: Float32Array, ops: GradeOp[]) {
  for (const op of ops) {
    let lo = 1, hi = 0;
    if (op.op === 'ramp') {
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] === 0) continue;
        const l = rgbToHsl(px[i], px[i + 1], px[i + 2])[2];
        lo = Math.min(lo, l);
        hi = Math.max(hi, l);
      }
    }
    const stops = op.op === 'ramp' ? op.colors.map(hex) : [];
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      let [h, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
      if (!matches(op.where, h, s, l)) continue;
      let rgb: [number, number, number];
      if (op.op === 'hsl') {
        if (op.setHue !== undefined) h = op.setHue;
        h += op.hueShift ?? 0;
        s = Math.max(0, Math.min(1, s * (op.sat ?? 1) + (op.satAdd ?? 0)));
        l = Math.max(0, Math.min(1, l * (op.light ?? 1) + (op.lightAdd ?? 0)));
        rgb = hslToRgb(h, s, l);
      } else {
        const t = hi > lo ? (l - lo) / (hi - lo) : 0.5;
        const k = t * (stops.length - 1);
        const j = Math.min(stops.length - 2, Math.floor(k));
        const f = k - j;
        rgb = [0, 1, 2].map((c) => stops[j][c] * (1 - f) + stops[j + 1][c] * f) as [number, number, number];
      }
      px[i] = rgb[0];
      px[i + 1] = rgb[1];
      px[i + 2] = rgb[2];
    }
  }
}

function over(dst: Float32Array, src: Float32Array) {
  for (let i = 0; i < dst.length; i += 4) {
    const a = src[i + 3] / 255;
    if (a === 0) continue;
    const da = dst[i + 3] / 255;
    const oa = a + da * (1 - a);
    for (let k = 0; k < 3; k++) dst[i + k] = (src[i + k] * a + dst[i + k] * da * (1 - a)) / oa;
    dst[i + 3] = oa * 255;
  }
}

function save(file: string, px: Float32Array, w = W, h = H) {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < px.length; i++) png.data[i] = Math.round(Math.max(0, Math.min(255, px[i])));
  writeFileSync(file, PNG.sync.write(png, { colorType: 6 }));
}

const dir = ensureSource();
mkdirSync(OUT, { recursive: true });
const manifest: Record<string, { file: string; stage: { x: number }; fx: { kind: string; file: string }[] }> = {};
const previews: Float32Array[] = [];
for (const [id, scene] of Object.entries(cfg.scenes)) {
  const back = new Float32Array(W * H * 4);
  const fx: { kind: string; file: string }[] = [];
  for (const spec of scene.layers) {
    const px = loadLayer(dir, spec.src);
    if (spec.grade) {
      const ops = cfg.grades[spec.grade];
      if (!ops) throw new Error(`unknown grade ${spec.grade}`);
      grade(px, ops);
    }
    if (spec.fx) {
      const file = `${id}-${spec.fx}.png`;
      save(join(OUT, file), px);
      fx.push({ kind: spec.fx, file });
    } else over(back, px);
  }
  save(join(OUT, `${id}.png`), back);
  manifest[id] = { file: `${id}.png`, stage: scene.stage, fx };
  previews.push(back);
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ width: W, height: H, source: cfg.source, scenes: manifest }, null, 1) + '\n');

if (process.argv.includes('--preview')) {
  const cols = 2, rows = Math.ceil(previews.length / cols);
  const pw = W * cols, ph = H * rows;
  const sheet = new Float32Array(pw * ph * 4);
  previews.forEach((p, n) => {
    const ox = (n % cols) * W, oy = Math.floor(n / cols) * H;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) sheet[((oy + y) * pw + ox + x) * 4 + k] = p[(y * W + x) * 4 + k];
  });
  mkdirSync(join(ROOT, 'screenshots'), { recursive: true });
  save(join(ROOT, 'screenshots', 'backdrops-preview.png'), sheet, pw, ph);
}
console.log(`${Object.keys(manifest).length} Hintergründe erzeugt.`);
