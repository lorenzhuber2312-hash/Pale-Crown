// Generates the battle sprite sheets.
// Heroes and humanoid enemies: parts of the Universal LPC Spritesheet Character Generator (see tools/sprites.yaml,
// CREDITS.md), east-facing rows re-laid into our animation layout, one sheet per part layer with its z order.
// Beasts that LPC lacks are still drawn procedurally (32 px puppets, doubled).
// Output: assets/sprites/<group>/<sheet>.png + Aseprite JSON (array frames, frameTags), assets/sprites/manifest.json,
// assets/sprites/CREDITS.csv, palette files in assets/palette/.
// Usage: node tools/gen-sprites.ts [--preview]   (--preview writes screenshots/sprites-preview.png)
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { Img } from './lib/png.ts';
import { ROOT, loadContent } from './lib/data.ts';
import { COLORS, PALETTE, type ColorName } from '../src/render/palette.ts';
import { TAGS, type AseSheet, type SpriteManifest } from '../src/render/spriteKit.ts';
import {
  HERO_DURATIONS, HERO_FRAME, HERO_TAGS, Rgba, buildPart, detectVariant, ensureLpc, ensurePaths,
  loadDef, loadPalettes, partDirs, type Part,
} from './lib/lpc.ts';

type V = [number, number];
const BEAST_FRAME = 32;
const BEAST_DURATIONS = [420, 420, 90, 90, 180, 120, 220, 160, 120, 200, 160, 260, 260, 110, 130, 160, 260, 700];

// ---------------------------------------------------------------- canvas helpers

class Frame {
  img = new Img(BEAST_FRAME, BEAST_FRAME);
  px(x: number, y: number, c: ColorName | null) {
    this.img.set(Math.round(x), Math.round(y), c === null ? null : COLORS[c]);
  }
  rect(x: number, y: number, w: number, h: number, c: ColorName) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
  }
  /** Bresenham line; thick adds a second pixel next to each point. */
  line(a: V, b: V, c: ColorName, thick = false) {
    for (const [x, y] of linePoints(a, b)) {
      this.px(x, y, c);
      if (thick) Math.abs(b[1] - a[1]) >= Math.abs(b[0] - a[0]) ? this.px(x + 1, y, c) : this.px(x, y - 1, c);
    }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: ColorName | ((dx: number, dy: number, d: number) => ColorName | null)) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const d = dx * dx + dy * dy;
        if (d <= 1.05) {
          const col = typeof c === 'function' ? c(x - cx, y - cy, d) : c;
          if (col) this.px(x, y, col);
        }
      }
  }
}

function linePoints([x0, y0]: V, [x1, y1]: V): V[] {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const out: V[] = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return out;
}



// ---------------------------------------------------------------- enemies

interface BeastPose {
  dx?: number;
  dy?: number;
  stretch?: number;
  open?: boolean;
  flat?: boolean;
  scale?: number;
  glow?: boolean;
  dead?: boolean;
  fade?: number;
}

// prettier-ignore
const BEAST_POSES: BeastPose[] = [
  {}, { dy: 1 },
  { dx: -2, flat: true }, { dx: 6, stretch: 2, open: true }, { dx: 3, stretch: 1 },
  { dx: -2, flat: true }, { dx: 6, stretch: 2, open: true }, { dx: 3, stretch: 1 },
  { glow: true, dy: -1 }, { glow: true, scale: 1, dy: -2, open: true }, { glow: true },
  { dx: -3, flat: true },
  { dx: -1, flat: true },
  { dx: -5, dy: -2 }, { dx: -3 },
  { flat: true, fade: 1 }, { flat: true, dx: -1, fade: 2 }, { dead: true, fade: 3 },
];

function rat(f: Frame, p: BeastPose) {
  const dx = p.dx ?? 0;
  const dy = (p.dy ?? 0) + (p.flat ? 1 : 0);
  const st = p.stretch ?? 0;
  const ry = p.flat ? 3 : 4;
  // tail
  f.line([7 + dx, 25 + dy], [3 + dx, 22 + dy], 'peach');
  f.line([3 + dx, 22 + dy], [1 + dx, 18 + dy], 'tan');
  // legs
  for (const x of [9, 12, 17, 20]) f.rect(x + dx + (x > 14 ? st : 0), 27, 1, 3, 'slate');
  f.ellipse(13 + dx + st / 2, 24 + dy, 7 + st / 2, ry, (_x, y) => (y < -ry + 1.5 ? 'slate' : y > ry - 1.2 ? 'ash' : 'stone'));
  // head
  const hx = 21 + dx + st;
  const hy = 23 + dy;
  f.ellipse(hx, hy, 4, 3, (_x, y) => (y > 1.5 ? 'ash' : 'stone'));
  f.rect(hx + 3, hy, 3, 2, 'stone');
  f.px(hx + 6, hy, 'peach');
  f.px(hx + 1, hy - 1, 'red');
  f.rect(hx - 2, hy - 5, 2, 3, 'stone');
  f.px(hx - 1, hy - 4, 'peach');
  for (const x of [hx + 3, hx + 5]) f.px(x, hy - 2, 'mist');
  if (p.open) {
    f.rect(hx + 2, hy + 2, 4, 1, 'blood');
    f.px(hx + 5, hy + 3, 'bone');
    f.px(hx + 3, hy + 3, 'bone');
  }
}

function wisp(f: Frame, p: BeastPose) {
  const fade = p.fade ?? 0;
  const r = 4.5 + (p.scale ?? 0) - fade * 1.2;
  const cx = 16 + (p.dx ?? 0);
  const cy = 17 + (p.dy ?? 0);
  if (r <= 0.5) {
    f.px(cx, cy, 'ice');
    f.px(cx - 3, cy + 2, 'sky');
    f.px(cx + 2, cy - 3, 'sky');
    return;
  }
  // trailing veil
  for (let i = 1; i <= 7 - fade * 2; i++) {
    const x = cx - 2 - i;
    const y = cy + 2 + Math.round(Math.sin(i * 0.9) * 1.5);
    f.px(x, y, i < 4 ? 'sky' : 'blue');
    if (i < 4) f.px(x, y + 1, 'blue');
  }
  f.ellipse(cx, cy, r, r, (x, y, d) => {
    if (d < 0.2) return fade ? 'ice' : 'parchment';
    if (d < 0.5) return 'ice';
    if (d < 0.8) return 'sky';
    return (Math.round(x) + Math.round(y)) % 2 === 0 ? 'blue' : null;
  });
  if (!fade) {
    f.px(cx + 1, cy - 1, 'navy');
    f.px(cx + 3, cy - 1, 'navy');
  }
  if (p.glow) for (const [x, y] of [[-6, -4], [5, -6], [7, 3], [-5, 5]] as V[]) f.px(cx + x, cy + y, 'ice');
}


function beastSheet(paint: (f: Frame, p: BeastPose) => void): Img {
  const sheet = new Img(BEAST_FRAME * BEAST_POSES.length, BEAST_FRAME);
  BEAST_POSES.forEach((pose, i) => {
    const f = new Frame();
    paint(f, pose);
    blitFrame(sheet, f.img, i, pose.dead ? 'flip' : undefined);
  });
  return sheet;
}

/** Copies one 32×32 frame into the sheet; 'rot' lays it on its back (90° ccw), 'flip' turns it upside down. */
function blitFrame(sheet: Img, src: Img, index: number, mode?: 'rot' | 'flip') {
  for (let y = 0; y < BEAST_FRAME; y++)
    for (let x = 0; x < BEAST_FRAME; x++) {
      const s = (y * BEAST_FRAME + x) * 4;
      if (!src.data[s + 3]) continue;
      let tx = x, ty = y;
      if (mode === 'rot') { tx = y; ty = BEAST_FRAME - 1 - x + 10; }
      if (mode === 'flip') { ty = 50 - y; }
      if (tx < 0 || ty < 0 || tx >= BEAST_FRAME || ty >= BEAST_FRAME) continue;
      sheet.data.set(src.data.subarray(s, s + 4), (ty * sheet.w + index * BEAST_FRAME + tx) * 4);
    }
}


// ---------------------------------------------------------------- LPC parts

interface Config {
  lpc: { repo: string; commit: string };
  skinTones: Record<string, string>;
  hairColors: Record<string, string>;
  base: Record<string, Part[]>;
  hair: Record<string, Part[]>;
  feature: Record<string, Part[]>;
  armor: Record<string, Part[]>;
  head: Record<string, Part[]>;
  cloak: Record<string, Part[]>;
  weapon: Record<string, Part[]>;
  offhand: Record<string, Part[]>;
  enemies: Record<string, { parts: Part[] }>;
}

const BODY_TYPES = { m: 'male', f: 'female' } as const;
type Bt = keyof typeof BODY_TYPES;

interface Job {
  kind: string;
  id: string;
  parts: Part[];
  bts: Bt[];
  recolor?: 'body' | 'hair';
}

interface OutSheet {
  name: string;
  layout: 'hero' | 'beast';
  group: 'hero' | 'enemy';
  img: Rgba;
  frame: number;
  tags: { name: string; from: number; to: number }[];
  durations: number[];
  z?: number;
  recolor?: { material: string; from: string };
}

function aseJson(s: OutSheet): AseSheet {
  const n = s.img.w / s.frame;
  return {
    frames: Array.from({ length: n }, (_, i) => ({
      filename: `${s.name} ${i}.aseprite`,
      frame: { x: i * s.frame, y: 0, w: s.frame, h: s.frame },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: s.frame, h: s.frame },
      sourceSize: { w: s.frame, h: s.frame },
      duration: s.durations[i],
    })),
    meta: {
      app: 'pale-crown tools/gen-sprites.ts',
      version: '2',
      image: `${s.name}.png`,
      format: 'RGBA8888',
      size: { w: s.img.w, h: s.img.h },
      scale: '1',
      frameTags: s.tags.map((t) => ({ ...t, direction: 'forward' })),
      layers: [],
    },
  } as AseSheet;
}

/** Feet position inside a frame: centre x, one below the lowest opaque row of frame 0. */
function anchorOf(img: Rgba, frame: number): [number, number] {
  for (let y = frame - 1; y >= 0; y--) for (let x = 0; x < frame; x++) if (img.data[(y * img.w + x) * 4 + 3]) return [frame / 2, y + 1];
  return [frame / 2, frame];
}

function composeLayers(layers: { z: number; img: Rgba }[]): Rgba {
  const sorted = [...layers].sort((a, b) => a.z - b.z);
  const out = new Rgba(sorted[0].img.w, sorted[0].img.h);
  for (const l of sorted) out.blit(l.img, 0, 0, l.img.w, l.img.h, 0, 0);
  return out;
}

function scaleImg(img: Img, f: number): Rgba {
  const s = img.scaled(f);
  return new Rgba(s.w, s.h, new Uint8Array(s.data));
}

async function main() {
  const cfg = parse(readFileSync(join(ROOT, 'tools', 'sprites.yaml'), 'utf8')) as Config;
  ensureLpc(cfg.lpc.repo, cfg.lpc.commit);

  const jobs: Job[] = [
    { kind: 'base', id: 'body', parts: cfg.base.body, bts: ['m', 'f'], recolor: 'body' },
    { kind: 'base', id: 'head', parts: cfg.base.head_m, bts: ['m'], recolor: 'body' },
    { kind: 'base', id: 'head', parts: cfg.base.head_f, bts: ['f'], recolor: 'body' },
    { kind: 'base', id: 'clothes', parts: cfg.base.clothes, bts: ['m', 'f'] },
    ...Object.entries(cfg.hair).map(([id, parts]) => ({ kind: 'hair', id, parts, bts: ['m', 'f'] as Bt[], recolor: 'hair' as const })),
    ...Object.entries(cfg.feature).map(([id, parts]) => ({ kind: 'feature', id, parts, bts: ['m', 'f'] as Bt[], recolor: 'hair' as const })),
    ...(['armor', 'head', 'cloak', 'weapon', 'offhand'] as const).flatMap((kind) =>
      Object.entries(cfg[kind]).map(([id, parts]) => ({ kind, id, parts, bts: ['m', 'f'] as Bt[] }))),
  ];

  // download what is needed
  const dirs = new Set<string>();
  for (const j of jobs) for (const bt of j.bts) for (const p of j.parts) partDirs(p, BODY_TYPES[bt]).forEach((d) => dirs.add(d));
  for (const e of Object.values(cfg.enemies)) for (const p of e.parts) partDirs(p, 'male').forEach((d) => dirs.add(d));
  ensurePaths([...dirs]);

  const sheets: OutSheet[] = [];
  const parts: Record<string, string[]> = {};
  const usedFiles = new Set<string>();

  for (const j of jobs) {
    // build per body type; identical results (same files) are stored once
    const built = new Map<Bt, { z: number; img: Rgba; files: string[] }[]>();
    for (const bt of j.bts) {
      const layers = [];
      for (const p of j.parts) layers.push(...(await buildPart(p, BODY_TYPES[bt])));
      built.set(bt, layers);
    }
    const sig = (bt: Bt) => built.get(bt)!.map((l) => l.files.join('|') + l.z).join('#');
    const shared = j.bts.length === 2 && sig('m') === sig('f');
    for (const bt of shared ? (['m'] as Bt[]) : j.bts) {
      const suffix = shared ? '' : `_${bt}`;
      const names: string[] = [];
      built.get(bt)!.forEach((l, i) => {
        const name = `${j.kind}_${j.id}${suffix}_${i}`;
        l.files.forEach((f) => usedFiles.add(f));
        let recolor: OutSheet['recolor'];
        if (j.recolor) {
          const from = detectVariant(l.img, j.recolor);
          if (from) recolor = { material: j.recolor, from };
        }
        sheets.push({ name, layout: 'hero', group: 'hero', img: l.img, frame: HERO_FRAME, tags: HERO_TAGS, durations: HERO_DURATIONS, z: l.z, recolor });
        names.push(name);
      });
      for (const b of shared ? j.bts : [bt]) parts[`${j.kind}:${j.id}:${b}`] = names;
    }
    if (built.get(j.bts[0])!.length === 0) console.warn(`Warnung: ${j.kind}:${j.id} ergab keine Bilder`);
  }

  // humanoid enemies: all layers composed into one sheet
  const enemies: Record<string, string> = {};
  for (const [id, e] of Object.entries(cfg.enemies)) {
    const layers = [];
    for (const p of e.parts) layers.push(...(await buildPart(p, 'male')));
    layers.forEach((l) => l.files.forEach((f) => usedFiles.add(f)));
    sheets.push({ name: id, layout: 'hero', group: 'enemy', img: composeLayers(layers), frame: HERO_FRAME, tags: HERO_TAGS, durations: HERO_DURATIONS });
    enemies[id] = id;
  }
  // beasts LPC does not have: procedural, doubled
  for (const [id, paint] of [['moor_rat', rat], ['will_o_wisp', wisp]] as const) {
    sheets.push({ name: id, layout: 'beast', group: 'enemy', img: scaleImg(beastSheet(paint), 2), frame: BEAST_FRAME * 2, tags: TAGS, durations: BEAST_DURATIONS });
    enemies[id] = id;
  }

  // write
  rmSync(join(ROOT, 'assets', 'sprites'), { recursive: true, force: true });
  const pal = loadPalettes();
  const manifest: SpriteManifest = {
    version: 2,
    skinTones: cfg.skinTones,
    hairColors: cfg.hairColors,
    palettes: { body: pal.body, hair: pal.hair },
    layouts: { hero: { tags: HERO_TAGS, durations: HERO_DURATIONS }, beast: { tags: TAGS, durations: BEAST_DURATIONS } },
    sheets: {},
    parts,
    enemies,
  };
  for (const s of sheets) {
    const dir = join(ROOT, 'assets', 'sprites', s.group);
    mkdirSync(dir, { recursive: true });
    s.img.save(join(dir, `${s.name}.png`));
    writeFileSync(join(dir, `${s.name}.json`), JSON.stringify(aseJson(s)) + '\n');
    manifest.sheets[s.name] = {
      file: `${s.group}/${s.name}.png`,
      layout: s.layout,
      frame: s.frame,
      anchor: anchorOf(s.group === 'hero' ? sheets.find((x) => x.name.startsWith('base_body'))!.img : s.img, s.frame),
      ...(s.z !== undefined ? { z: s.z } : {}),
      ...(s.recolor ? { recolor: s.recolor } : {}),
    };
  }
  writeFileSync(join(ROOT, 'assets', 'sprites', 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');

  // credits: every sheet definition we used lists its authors, licenses and sources
  const credited = new Map<string, { file: string; authors: string; licenses: string; urls: string }>();
  const allParts = [...jobs.flatMap((j) => j.parts), ...Object.values(cfg.enemies).flatMap((e) => e.parts)];
  for (const p of allParts)
    for (const c of loadDef(p.def).credits ?? [])
      credited.set(c.file, { file: c.file, authors: c.authors.join(', '), licenses: c.licenses.join(', '), urls: c.urls.join(' ') });
  const rows = [...credited.values()].sort((a, b) => a.file.localeCompare(b.file));
  const csv = ['file,authors,licenses,urls', ...rows.map((r) => [r.file, r.authors, r.licenses, r.urls].map((v) => `"${v.replace(/"/g, '""')}"`).join(','))];
  writeFileSync(join(ROOT, 'assets', 'sprites', 'CREDITS.csv'), csv.join('\n') + '\n');
  const authors = [...new Set(rows.flatMap((r) => r.authors.split(',').map((a) => a.trim()).filter(Boolean)))].sort((a, b) => a.localeCompare(b));
  const licenses = [...new Set(rows.flatMap((r) => r.licenses.split(',').map((a) => a.trim()).filter(Boolean)))].sort();
  writeFileSync(join(ROOT, 'assets', 'sprites', 'credits.json'), JSON.stringify({ source: 'Universal LPC Spritesheet Character Generator', commit: cfg.lpc.commit, authors, licenses }, null, 1) + '\n');
  void usedFiles;

  writePalette();
  console.log(`${sheets.length} Sprite-Sheets, ${rows.length} Credits-Einträge, ${authors.length} Autorinnen und Autoren.`);
  if (process.argv.includes('--preview')) preview(sheets, parts);
}

function writePalette() {
  const dir = join(ROOT, 'assets', 'palette');
  mkdirSync(dir, { recursive: true });
  const gpl = ['GIMP Palette', 'Name: Pale Crown', 'Columns: 8', '#'];
  for (const [name, hex] of PALETTE) {
    const n = parseInt(hex.slice(1), 16);
    gpl.push(`${String(n >> 16).padStart(3)} ${String((n >> 8) & 255).padStart(3)} ${String(n & 255).padStart(3)}\t${name}`);
  }
  writeFileSync(join(dir, 'pale-crown.gpl'), gpl.join('\n') + '\n');
  writeFileSync(join(dir, 'pale-crown.hex'), PALETTE.map(([, h]) => h.slice(1)).join('\n') + '\n');
}

/** Contact sheet: each class in its start gear on a different hero, plus enemies; selected frames, 2× scaled. */
function preview(sheets: OutSheet[], parts: Record<string, string[]>) {
  const { content } = loadContent();
  const cfg = parse(readFileSync(join(ROOT, 'tools', 'sprites.yaml'), 'utf8')) as Config;
  const pal = loadPalettes();
  const pick = [49, 0, 4, 10, 12, 13, 26, 30, 38, 40, 44, 48];
  const heroes = ['arnulf', 'runa', 'oda', 'bertram', 'gesa', 'hilke', 'siegmar', 'alwine', 'arnulf', 'runa', 'bertram', 'gesa'];
  // class start gear first, then test loadouts with the other gear parts
  const loadouts: string[][] = [
    ...Object.values(content.classes).map((cls) => cls.startItems.map((id) => content.items[id]).filter((it) => it?.sprite && it.slot).map((g) => `${g!.slot}:${g!.sprite}`)),
    ['armor:plate', 'head:bascinet', 'weapon:sword_warden', 'offhand:shield_kite', 'cloak:cape_crimson'],
    ['armor:chainmail', 'head:kettle', 'weapon:axe_war', 'offhand:shield_heater'],
    ['armor:ashen_robe', 'head:hood_grey', 'weapon:staff_crystal', 'cloak:cape_tattered'],
    ['armor:jerkin', 'head:horned', 'weapon:spear'],
    ['armor:cloak_dark', 'weapon:scythe', 'cloak:cape_tattered'],
    ['armor:gambeson', 'weapon:bow_recurve', 'head:kettle'],
    ['armor:robe', 'weapon:staff_gnarled', 'weapon:sword_arming'].slice(0, 2),
  ];
  const rows: Rgba[] = [];
  loadouts.forEach((gear, i) => {
    const h = content.heroes[heroes[i % heroes.length]];
    const bt: Bt = h.gender === 'f' ? 'f' : 'm';
    const keys = ['base:body', 'base:head', h.look.hair !== 'bald' ? `hair:${h.look.hair}` : '', h.look.feature ? `feature:${h.look.feature}` : '',
      gear.some((g) => g.startsWith('armor:')) ? '' : 'base:clothes', ...gear].filter(Boolean);
    const layers = keys.flatMap((k) => parts[`${k}:${bt}`] ?? []).map((n) => sheets.find((s) => s.name === n)!).map((s) => {
      const img = new Rgba(s.img.w, s.img.h, new Uint8Array(s.img.data));
      if (s.recolor) {
        const target = s.recolor.material === 'body' ? cfg.skinTones[h.look.skin] : cfg.hairColors[h.look.hairColor];
        const from = pal[s.recolor.material][s.recolor.from];
        const to = pal[s.recolor.material][target];
        const m = new Map<string, string>();
        from?.forEach((c, k) => to?.[k] && m.set(c.toLowerCase().slice(1), to[k].toLowerCase().slice(1)));
        for (let p = 0; p < img.data.length; p += 4) {
          const key = ((img.data[p] << 16) | (img.data[p + 1] << 8) | img.data[p + 2]).toString(16).padStart(6, '0');
          const t = m.get(key);
          if (t && img.data[p + 3]) {
            const n = parseInt(t, 16);
            img.data.set([n >> 16, (n >> 8) & 255, n & 255], p);
          }
        }
      }
      return { z: s.z ?? 0, img };
    });
    rows.push(composeLayers(layers));
  });
  for (const id of ['grey_one']) rows.push(sheets.find((s) => s.name === id)!.img);
  const F = HERO_FRAME;
  const crop = 24; // trim empty margins of the 128 frame
  const cw = F - 2 * crop;
  const out = new Rgba(cw * pick.length, cw * rows.length);
  rows.forEach((r, y) => pick.forEach((f, x) => out.blit(r, f * F + crop, crop, cw, cw, x * cw, y * cw)));
  const bg = new Img(out.w, out.h);
  for (let y = 0; y < bg.h; y++) for (let x = 0; x < bg.w; x++) bg.set(x, y, (Math.floor(x / cw) + Math.floor(y / cw)) % 2 ? COLORS.ash : COLORS.stone);
  const final = new Rgba(bg.w, bg.h, new Uint8Array(bg.data));
  final.blit(out, 0, 0, out.w, out.h, 0, 0);
  mkdirSync(join(ROOT, 'screenshots'), { recursive: true });
  const img = new Img(final.w, final.h);
  img.data.set(final.data);
  img.scaled(2).save(join(ROOT, 'screenshots', 'sprites-preview.png'));
  console.log('Vorschau: screenshots/sprites-preview.png');
}

void main();
