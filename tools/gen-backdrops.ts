// Builds scene backdrops from the CraftPix battleground layers (see tools/backdrops.yaml).
// Usage: node tools/gen-backdrops.ts [--preview]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { parse } from 'yaml';
import { ROOT } from './lib/data.ts';
import { grade, type GradeOp } from './lib/grade.ts';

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
