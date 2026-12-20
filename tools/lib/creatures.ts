// Creature sheets cut 1:1 from free LPC-style sources (tools/creatures.yaml). Used by tools/gen-sprites.ts.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parse } from 'yaml';
import { readFileSync } from 'node:fs';
import { ROOT } from './data.ts';
import { Rgba } from './lpc.ts';
import { grade, type GradeOp } from './grade.ts';
import { RIGS } from './willowMother.ts';

export const CREATURE_TAGS = ['idle', 'attack', 'cast', 'hit', 'death'] as const;

interface TagSpec {
  src?: string;
  file?: string;
  cell?: [number, number];
  at?: [number, number];
  frames: [number, number][];
  ms: number;
}
interface CreatureSpec {
  src: string;
  file?: string;
  frame: number;
  grade?: string;
  cell: [number, number];
  at?: [number, number];
  mirror?: boolean;
  /** raise floating creatures above the ground line (px) */
  lift?: number;
  /** rigged creature: crop [x, y, w, h] from the source and animate it in code (RIGS) */
  crop?: [number, number, number, number];
  rig?: string;
  tags: Partial<Record<(typeof CREATURE_TAGS)[number], TagSpec>>;
}
export interface SourceSpec { url: string; page: string; author: string; license: string }
export interface CreatureConfig {
  sources: Record<string, SourceSpec>;
  grades: Record<string, GradeOp[]>;
  creatures: Record<string, CreatureSpec>;
}

export interface CreatureSheet {
  id: string;
  img: Rgba;
  frame: number;
  tags: { name: string; from: number; to: number }[];
  durations: number[];
  sources: string[];
}

const CACHE = join(ROOT, '.cache', 'oga', 'creatures');

export function loadCreatureConfig(): CreatureConfig {
  return parse(readFileSync(join(ROOT, 'tools', 'creatures.yaml'), 'utf8')) as CreatureConfig;
}

/** Downloads (and unzips) a source once; returns its folder or file path in the cache. */
export function ensureSource(src: SourceSpec): string {
  mkdirSync(CACHE, { recursive: true });
  const name = decodeURIComponent(basename(src.url));
  const file = join(CACHE, name);
  if (!existsSync(file)) execFileSync('curl', ['-sSfL', '-o', file, src.url], { stdio: 'inherit' });
  if (!name.endsWith('.zip')) return file;
  const dir = join(CACHE, name.replace(/\.zip$/, ''));
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('unzip', ['-oq', file, '-d', dir]);
  }
  return dir;
}

function sheetFile(cfg: CreatureConfig, srcId: string, file?: string): string {
  const src = cfg.sources[srcId];
  if (!src) throw new Error(`creatures.yaml: unknown source ${srcId}`);
  const base = ensureSource(src);
  return file ? join(base, file) : base;
}

/** Builds one strip per creature: tags in CREATURE_TAGS order, each frame bottom-centred in frame×frame. */
export function buildCreatures(cfg: CreatureConfig): CreatureSheet[] {
  const out: CreatureSheet[] = [];
  const cache = new Map<string, Rgba>();
  const load = (f: string) => {
    let img = cache.get(f);
    if (!img) cache.set(f, (img = Rgba.load(f)));
    return img;
  };
  for (const [id, c] of Object.entries(cfg.creatures)) {
    if (c.rig) {
      out.push(buildRigged(cfg, id, c, load));
      continue;
    }
    const frames: { img: Rgba; sx: number; sy: number; w: number; h: number }[] = [];
    const tags: CreatureSheet['tags'] = [];
    const durations: number[] = [];
    const sources = new Set<string>();
    for (const name of CREATURE_TAGS) {
      const t = c.tags[name] ?? (name === 'cast' ? c.tags.attack : undefined);
      if (!t) throw new Error(`creatures.yaml: ${id} has no ${name}`);
      const srcId = t.src ?? c.src;
      sources.add(srcId);
      const img = load(sheetFile(cfg, srcId, t.file ?? (t.src ? undefined : c.file)));
      const [cw, ch] = t.cell ?? c.cell;
      const [ax, ay] = t.at ?? (t.src || t.file ? [0, 0] : c.at ?? [0, 0]);
      tags.push({ name, from: frames.length, to: frames.length + t.frames.length - 1 });
      for (const [col, row] of t.frames) {
        frames.push({ img, sx: ax + col * cw, sy: ay + row * ch, w: cw, h: ch });
        durations.push(t.ms);
      }
    }
    const F = c.frame;
    const sheet = new Rgba(F * frames.length, F);
    frames.forEach((f, i) => {
      const dx = i * F + Math.floor((F - f.w) / 2);
      const dy = F - f.h - (c.lift ?? 0);
      sheet.blit(f.img, f.sx, f.sy, f.w, f.h, dx, dy);
    });
    if (c.mirror) mirrorFrames(sheet, F);
    if (c.grade) {
      const ops = cfg.grades[c.grade];
      if (!ops) throw new Error(`creatures.yaml: unknown grade ${c.grade}`);
      grade(sheet.data, ops);
    }
    out.push({ id, img: sheet, frame: F, tags, durations, sources: [...sources] });
  }
  return out;
}

function buildRigged(cfg: CreatureConfig, id: string, c: CreatureSpec, load: (f: string) => Rgba): CreatureSheet {
  const rig = RIGS[c.rig!];
  if (!rig || !c.crop) throw new Error(`creatures.yaml: ${id} needs a known rig and a crop`);
  const [x, y, w, hgt] = c.crop;
  const base = new Rgba(w, hgt);
  base.blit(load(sheetFile(cfg, c.src, c.file)), x, y, w, hgt, 0, 0);
  if (c.grade) grade(base.data, cfg.grades[c.grade] ?? []);
  const { frames, tags } = rig(base, c.frame);
  const F = c.frame;
  const sheet = new Rgba(F * frames.length, F);
  frames.forEach((f, i) => sheet.blit(f, 0, 0, F, F, i * F, 0));
  const outTags: CreatureSheet['tags'] = [];
  const durations: number[] = [];
  for (const t of tags) {
    outTags.push({ name: t.name, from: durations.length, to: durations.length + t.count - 1 });
    for (let i = 0; i < t.count; i++) durations.push(t.ms);
  }
  for (const name of CREATURE_TAGS) if (!outTags.some((t) => t.name === name)) throw new Error(`rig ${c.rig} has no ${name}`);
  return { id, img: sheet, frame: F, tags: outTags, durations, sources: [c.src] };
}

function mirrorFrames(img: Rgba, F: number) {
  const n = img.w / F;
  for (let i = 0; i < n; i++)
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < F / 2; x++) {
        const a = (y * img.w + i * F + x) * 4, b = (y * img.w + i * F + F - 1 - x) * 4;
        for (let k = 0; k < 4; k++) {
          const t = img.data[a + k];
          img.data[a + k] = img.data[b + k];
          img.data[b + k] = t;
        }
      }
}
