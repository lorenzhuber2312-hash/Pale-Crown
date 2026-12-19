// Access to the Universal LPC Spritesheet Character Generator assets (sparse git checkout in .cache/lpc).
// Resolves a part (sheet definition + variant) into frames of our battle layout.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { ROOT } from './data.ts';

export const LPC_DIR = join(ROOT, '.cache', 'lpc');
export const LPC_FRAME = 64;
/** our hero frame: LPC 64 px frames are centred in 128 px, oversize weapon swings are cropped to it */
export const HERO_FRAME = 128;

export interface Part {
  def: string;
  variant?: string;
  color?: string;
  material?: string;
}

interface DefLayer {
  zPos: number;
  custom_animation?: string;
  [bodyType: string]: string | number | undefined;
}

interface SheetDef {
  name: string;
  variants?: string[];
  recolors?: { material?: string; base?: string; color_1?: { material: string; base?: string } };
  credits?: { file: string; authors: string[]; licenses: string[]; urls: string[]; notes?: string }[];
  [layer: string]: unknown;
}

function git(args: string[], cwd = LPC_DIR) {
  return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}

/** Clones the pinned commit sparsely (definitions, palettes, custom animations) if missing. */
export function ensureLpc(repo: string, commit: string): void {
  if (!existsSync(join(LPC_DIR, '.git'))) {
    mkdirSync(join(ROOT, '.cache'), { recursive: true });
    execFileSync('git', ['clone', '--filter=blob:none', '--no-checkout', repo, LPC_DIR], { stdio: 'inherit' });
    git(['sparse-checkout', 'init', '--no-cone']);
  }
  const head = git(['rev-parse', 'HEAD']).trim();
  git(['sparse-checkout', 'set', '--no-cone', '/CREDITS.csv', '/sheet_definitions/', '/sources/custom-animations.ts', '/tools/palettes/']);
  if (head !== commit || !existsSync(join(LPC_DIR, 'sheet_definitions'))) git(['checkout', '--quiet', commit]);
}

const added = new Set<string>();
/** Makes sure the given spritesheet folders are checked out (downloads on first use). */
export function ensurePaths(dirs: string[]): void {
  const missing = dirs.filter((d) => !added.has(d) && !existsSync(join(LPC_DIR, 'spritesheets', d)));
  if (missing.length) git(['sparse-checkout', 'add', ...missing.map((d) => `/spritesheets/${d}`)]);
  for (const d of dirs) added.add(d);
}

export function loadDef(path: string): SheetDef {
  return JSON.parse(readFileSync(join(LPC_DIR, 'sheet_definitions', `${path}.json`), 'utf8'));
}

export function defLayers(def: SheetDef): DefLayer[] {
  return Object.keys(def)
    .filter((k) => /^layer_\d+$/.test(k))
    .map((k) => def[k] as DefLayer);
}

const BODY_FALLBACK = ['male', 'female', 'adult', 'muscular', 'teen'];
export function layerPath(layer: DefLayer, bodyType: string): string | undefined {
  for (const bt of [bodyType, ...BODY_FALLBACK]) {
    const p = layer[bt];
    if (typeof p === 'string') return p;
  }
  return undefined;
}

// ---------------------------------------------------------------- custom (oversize) animations

interface CustomAnim {
  frameSize: number;
  frames: string[][];
}
let customAnims: Record<string, CustomAnim> | null = null;
export async function loadCustomAnims(): Promise<Record<string, CustomAnim>> {
  if (!customAnims) {
    const mod = await import(join(LPC_DIR, 'sources', 'custom-animations.ts'));
    customAnims = mod.customAnimations as Record<string, CustomAnim>;
  }
  return customAnims;
}

// ---------------------------------------------------------------- our layout

/** [LPC animation, frame index] for every frame of our hero sheet. */
export const HERO_LAYOUT: [string, number][] = [
  ['walk', 0],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => ['walk', i] as [string, number]),
  ...[0, 1, 2, 3, 4, 5].map((i) => ['slash', i] as [string, number]),
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ['thrust', i] as [string, number]),
  ...Array.from({ length: 13 }, (_, i) => ['shoot', i] as [string, number]),
  ...[0, 1, 2, 3, 4, 5, 6].map((i) => ['spellcast', i] as [string, number]),
  ...[0, 1, 2, 3, 4, 5].map((i) => ['hurt', i] as [string, number]),
  // facing the viewer (walk frame 0 of the south row): source for portraits
  ['front', 0],
];

export const HERO_TAGS = [
  { name: 'idle', from: 0, to: 0 },
  { name: 'walk', from: 1, to: 8 },
  { name: 'attack', from: 9, to: 14 },
  { name: 'thrust', from: 15, to: 22 },
  { name: 'shoot', from: 23, to: 35 },
  { name: 'cast', from: 36, to: 42 },
  { name: 'death', from: 43, to: 48 },
  { name: 'hit', from: 0, to: 0 },
  { name: 'block', from: 16, to: 16 },
  { name: 'dodge', from: 1, to: 8 },
  { name: 'portrait', from: 49, to: 49 },
];

const ANIM_MS: Record<string, number> = { walk: 80, slash: 75, thrust: 70, shoot: 55, spellcast: 90, hurt: 130 };
export const HERO_DURATIONS = HERO_LAYOUT.map(([a], i) => (i === 0 ? 500 : ANIM_MS[a] ?? 500));

const EAST_ROW = 3;
const SOUTH_ROW = 2;
const FALLBACK: Record<string, string[]> = {
  shoot: ['thrust', 'spellcast', 'slash', 'walk'],
  spellcast: ['thrust', 'shoot', 'slash', 'walk'],
  thrust: ['spellcast', 'shoot', 'slash', 'walk'],
  slash: ['thrust', 'spellcast', 'walk'],
  hurt: [],
  walk: [],
};

// ---------------------------------------------------------------- pixels

export class Rgba {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
  constructor(w: number, h: number, data?: Uint8Array) {
    this.w = w;
    this.h = h;
    this.data = data ?? new Uint8Array(w * h * 4);
  }
  static load(file: string): Rgba {
    const png = PNG.sync.read(readFileSync(file));
    return new Rgba(png.width, png.height, new Uint8Array(png.data));
  }
  /** copies a w×h block from src (sx,sy) to (dx,dy); only opaque pixels; clipped */
  blit(src: Rgba, sx: number, sy: number, w: number, h: number, dx: number, dy: number) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const tx = dx + x, ty = dy + y;
        if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) continue;
        const sxx = sx + x, syy = sy + y;
        if (sxx < 0 || syy < 0 || sxx >= src.w || syy >= src.h) continue;
        const s = (syy * src.w + sxx) * 4;
        if (src.data[s + 3] < 128) continue;
        const d = (ty * this.w + tx) * 4;
        this.data[d] = src.data[s];
        this.data[d + 1] = src.data[s + 1];
        this.data[d + 2] = src.data[s + 2];
        this.data[d + 3] = 255;
      }
  }
  empty(): boolean {
    for (let i = 3; i < this.data.length; i += 4) if (this.data[i]) return false;
    return true;
  }
  save(file: string) {
    const png = new PNG({ width: this.w, height: this.h });
    png.data = Buffer.from(this.data);
    writeFileSync(file, PNG.sync.write(png));
  }
}

// ---------------------------------------------------------------- palettes

type Palettes = Record<string, Record<string, string[]>>;
let palettes: Palettes | null = null;
export function loadPalettes(): Palettes {
  if (!palettes) {
    palettes = {};
    for (const m of ['body', 'hair', 'cloth', 'metal']) {
      const f = join(LPC_DIR, 'tools', 'palettes', `ulpc-${m}-palettes.json`);
      if (existsSync(f)) palettes[m] = JSON.parse(readFileSync(f, 'utf8'));
    }
  }
  return palettes;
}

const hexKey = (h: string) => h.toLowerCase().replace('#', '');
const pxKey = (d: Uint8Array, i: number) => ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]).toString(16).padStart(6, '0');

/** The palette variant whose colours cover most opaque pixels. */
export function detectVariant(img: Rgba, material: string): string | undefined {
  const pal = loadPalettes()[material];
  if (!pal) return undefined;
  const counts = new Map<string, number>();
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3]) {
    const k = pxKey(img.data, i);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestN = 0;
  for (const [name, cols] of Object.entries(pal)) {
    const n = [...new Set(cols.map(hexKey))].reduce((s, c) => s + (counts.get(c) ?? 0), 0);
    if (n > bestN) {
      best = name;
      bestN = n;
    }
  }
  return best;
}

export function paletteMap(material: string, from: string, to: string): Map<string, string> {
  const pal = loadPalettes()[material];
  const m = new Map<string, string>();
  if (!pal?.[from] || !pal[to]) return m;
  pal[from].forEach((c, i) => {
    const t = pal[to][i];
    if (t && !m.has(hexKey(c))) m.set(hexKey(c), hexKey(t));
  });
  return m;
}

export function recolorRgba(img: Rgba, map: Map<string, string>) {
  for (let i = 0; i < img.data.length; i += 4) {
    if (!img.data[i + 3]) continue;
    const t = map.get(pxKey(img.data, i));
    if (t) {
      const n = parseInt(t, 16);
      img.data[i] = n >> 16;
      img.data[i + 1] = (n >> 8) & 255;
      img.data[i + 2] = n & 255;
    }
  }
}

// ---------------------------------------------------------------- part -> layer sheets

export interface LayerSheet {
  z: number;
  img: Rgba;
  files: string[];
}

function firstExisting(cands: string[]): string | undefined {
  return cands.find((c) => existsSync(join(LPC_DIR, 'spritesheets', c)));
}

/** Folders a part needs (for sparse checkout). */
export function partDirs(part: Part, bodyType: string): string[] {
  const def = loadDef(part.def);
  return defLayers(def).map((l) => layerPath(l, bodyType)).filter((p): p is string => !!p).map((p) => p.replace(/\/$/, ''));
}

/** Builds one sheet per definition layer in our hero layout. */
export async function buildPart(part: Part, bodyType: string): Promise<LayerSheet[]> {
  const def = loadDef(part.def);
  const custom = await loadCustomAnims();
  const variant = part.variant ?? def.variants?.[0];
  const out: LayerSheet[] = [];
  const anims = [...new Set(HERO_LAYOUT.map(([a]) => a))];
  for (const layer of defLayers(def)) {
    const base = layerPath(layer, bodyType);
    if (!base) continue;
    const sheet = new Rgba(HERO_FRAME * HERO_LAYOUT.length, HERO_FRAME);
    const files: string[] = [];
    const ca = layer.custom_animation;
    if (ca) {
      // oversize walk sheets (bows): only needed when the part has no standard walk of its own
      if (ca.startsWith('walk') && defLayers(def).some((l) => !l.custom_animation && firstExisting([`${layerPath(l, bodyType)}walk/${variant}.png`, `${layerPath(l, bodyType)}walk.png`]))) continue;
      const anim = custom[ca];
      if (!anim) continue;
      const file = firstExisting([`${base}${variant}.png`, `${base.replace(/\/$/, '')}.png`]);
      if (!file) continue;
      const src = Rgba.load(join(LPC_DIR, 'spritesheets', file));
      files.push(file);
      const fs = anim.frameSize;
      const row = anim.frames[EAST_ROW] ?? anim.frames[0];
      const done = new Set<number>();
      row.forEach((spec, col) => {
        const [name, k] = spec.split(',');
        const a = name.split('-')[0];
        const target = HERO_LAYOUT.findIndex(([la, li]) => la === a && li === Number(k));
        if (target < 0 || done.has(target)) return;
        done.add(target);
        const off = (HERO_FRAME - fs) / 2;
        const rowIdx = anim.frames[EAST_ROW] ? EAST_ROW : 0;
        sheet.blit(src, col * fs, rowIdx * fs, fs, fs, target * HERO_FRAME + off, off);
      });
    } else {
      const found = new Map<string, number>();
      for (const a of anims) {
        const file = firstExisting([`${base}${a}/${variant}.png`, `${base}${a}.png`, `${base}${variant}/${a}.png`]);
        if (!file) continue;
        found.set(a, 0);
        const src = Rgba.load(join(LPC_DIR, 'spritesheets', file));
        files.push(file);
        const rows = Math.floor(src.h / LPC_FRAME);
        const row = rows >= 4 ? EAST_ROW : 0;
        HERO_LAYOUT.forEach(([la, li], target) => {
          if (la !== a || (li + 1) * LPC_FRAME > src.w) return;
          const off = (HERO_FRAME - LPC_FRAME) / 2;
          sheet.blit(src, li * LPC_FRAME, row * LPC_FRAME, LPC_FRAME, LPC_FRAME, target * HERO_FRAME + off, off);
          found.set(a, Math.max(found.get(a) ?? 0, li + 1));
        });
        if (a === 'walk' && rows >= 4) {
          const front = HERO_LAYOUT.findIndex(([la]) => la === 'front');
          const off = (HERO_FRAME - LPC_FRAME) / 2;
          sheet.blit(src, 0, SOUTH_ROW * LPC_FRAME, LPC_FRAME, LPC_FRAME, front * HERO_FRAME + off, off);
        }
      }
      // clothes without an animation borrow the closest one, so nobody fights naked; weapons simply vanish
      if (!part.def.startsWith('weapons/')) {
        for (const a of anims) {
          if (found.has(a)) continue;
          const from = (FALLBACK[a] ?? []).find((b) => found.get(b));
          if (!from) continue;
          const n = found.get(from)!;
          const srcIdx = HERO_LAYOUT.findIndex(([la]) => la === from);
          HERO_LAYOUT.forEach(([la, li], target) => {
            if (la !== a) return;
            sheet.blit(sheet, (srcIdx + Math.min(li, n - 1)) * HERO_FRAME, 0, HERO_FRAME, HERO_FRAME, target * HERO_FRAME, 0);
          });
        }
      }
    }
    if (sheet.empty()) continue;
    if (part.color) {
      const material = part.material ?? def.recolors?.material ?? def.recolors?.color_1?.material ?? 'cloth';
      const from = detectVariant(sheet, material);
      if (from) recolorRgba(sheet, paletteMap(material, from, part.color));
    }
    out.push({ z: layer.zPos, img: sheet, files });
  }
  return out;
}

/** Credits rows (authors, licenses, urls) for the given spritesheet files. */
export function creditsFor(files: string[]): { file: string; authors: string; licenses: string; urls: string }[] {
  const csv = readFileSync(join(LPC_DIR, 'CREDITS.csv'), 'utf8').split('\n').slice(1);
  const rows = csv.map(parseCsvLine).filter((r) => r.length >= 5);
  const byFile = new Map(rows.map((r) => [r[0], r]));
  const out = new Map<string, string[]>();
  for (const f of files) {
    // variant files (anim/variant.png) are credited under anim.png or a parent entry
    const parts = f.split('/');
    const cands = [f, parts.slice(0, -1).join('/') + '.png'];
    for (let i = parts.length - 1; i > 0; i--) cands.push(parts.slice(0, i).join('/'), parts.slice(0, i).join('/') + '/');
    const hit = cands.map((c) => byFile.get(c)).find(Boolean)
      ?? rows.find((r) => r[0].endsWith('/') ? f.startsWith(r[0]) : f.startsWith(r[0].replace(/\.png$/, '') + '/'));
    if (hit) out.set(hit[0], hit);
  }
  return [...out.values()].map((r) => ({ file: r[0], authors: r[2], licenses: r[3], urls: r[4] }));
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
