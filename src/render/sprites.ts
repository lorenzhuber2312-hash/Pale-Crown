// Runtime sprite loading and compositing (browser). A hero is stacked from LPC part layers (sorted by z),
// with skin and hair recoloured from the hero's look. Enemies are single sheets.
import type { Content, HeroState } from '../engine/types.ts';
import { blitOver, recolor, type Rgb, type SpriteManifest } from './spriteKit.ts';
import manifestJson from '../../assets/sprites/manifest.json';

const manifest = manifestJson as unknown as SpriteManifest;
const urls = import.meta.glob('../../assets/sprites/*/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export interface Sheet {
  canvas: HTMLCanvasElement;
  frame: number;
  /** feet position inside a frame */
  anchor: [number, number];
  tags: Record<string, { from: number; to: number }>;
  durations: number[];
}

const pixels = new Map<string, Promise<{ data: Uint8ClampedArray; w: number; h: number } | null>>();

function loadPixels(name: string) {
  let p = pixels.get(name);
  if (!p) {
    const entry = manifest.sheets[name];
    const url = entry && urls[`../../assets/sprites/${entry.file}`];
    p = !url
      ? Promise.resolve(null)
      : new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            const ctx = c.getContext('2d', { willReadFrequently: true })!;
            ctx.drawImage(img, 0, 0);
            resolve({ data: ctx.getImageData(0, 0, img.width, img.height).data, w: img.width, h: img.height });
          };
          img.onerror = () => resolve(null);
          img.src = url;
        });
    pixels.set(name, p);
  }
  return p;
}

function meta(name: string) {
  const entry = manifest.sheets[name];
  const layout = manifest.layouts[entry.layout];
  return {
    frame: entry.frame,
    anchor: entry.anchor,
    tags: Object.fromEntries(layout.tags.map((t) => [t.name, { from: t.from, to: t.to }])),
    durations: layout.durations,
  };
}

function toSheet(data: Uint8ClampedArray, w: number, h: number, name: string): Sheet {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  return { canvas, ...meta(name) };
}

const hex = (h: string): Rgb => {
  const n = parseInt(h.replace('#', ''), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

function paletteMap(material: string, from: string, to: string | undefined): Map<number, Rgb> {
  const pal = manifest.palettes[material];
  const m = new Map<number, Rgb>();
  if (!to || !pal?.[from] || !pal[to]) return m;
  pal[from].forEach((c, i) => {
    const [r, g, b] = hex(c);
    const key = (r << 16) | (g << 8) | b;
    if (pal[to][i] && !m.has(key)) m.set(key, hex(pal[to][i]));
  });
  return m;
}

type Equipment = HeroState['equipment'];

/** Layer sheet names for a hero look and gear, back to front. */
export function lookLayers(c: Content, heroId: string, equipment: Equipment = {}, weapons = true): string[] {
  const def = c.heroes[heroId];
  const look = def?.look ?? {};
  const bt = def?.gender === 'f' ? 'f' : 'm';
  const sprite = (slot: keyof Equipment) => {
    const eq = equipment[slot];
    return eq ? c.items[eq.item]?.sprite : undefined;
  };
  const armor = sprite('armor');
  const keys = [
    'base:body',
    'base:head',
    look.hair && look.hair !== 'bald' ? `hair:${look.hair}` : '',
    look.feature ? `feature:${look.feature}` : '',
    armor && manifest.parts[`armor:${armor}:${bt}`] ? `armor:${armor}` : 'base:clothes',
    sprite('cloak') ? `cloak:${sprite('cloak')}` : '',
    sprite('head') ? `head:${sprite('head')}` : '',
    weapons && sprite('weapon') ? `weapon:${sprite('weapon')}` : '',
    weapons && sprite('offhand') ? `offhand:${sprite('offhand')}` : '',
  ].filter(Boolean);
  return keys
    .flatMap((k) => manifest.parts[`${k}:${bt}`] ?? [])
    .sort((a, b) => (manifest.sheets[a].z ?? 0) - (manifest.sheets[b].z ?? 0));
}

export function heroLayers(c: Content, hero: HeroState): string[] {
  return lookLayers(c, hero.heroId, hero.equipment);
}

const cache = new Map<string, Promise<Sheet | null>>();

export function heroSheet(c: Content, hero: HeroState): Promise<Sheet | null> {
  return composeSheet(c, hero.heroId, heroLayers(c, hero));
}

/** Portrait size in art pixels (head and shoulders from the front-facing frame). */
export const PORTRAIT = 32;

/** Draws a hero portrait: front frame, no weapons, cropped to head and shoulders. */
export async function drawHeroPortrait(ctx: CanvasRenderingContext2D, c: Content, heroId: string, equipment: Equipment = {}): Promise<boolean> {
  const sheet = await composeSheet(c, heroId, lookLayers(c, heroId, equipment, false));
  const tag = sheet?.tags.portrait;
  if (!sheet || !tag) return false;
  // LPC frames sit centred in the 128 px frame; the head of a 64 px figure is near its top
  const ox = tag.from * sheet.frame + sheet.frame / 2 - PORTRAIT / 2;
  const oy = sheet.frame / 2 - 32 + 11;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sheet.canvas, ox, oy, PORTRAIT, PORTRAIT, 0, 0, PORTRAIT, PORTRAIT);
  return true;
}

function composeSheet(c: Content, heroId: string, layers: string[]): Promise<Sheet | null> {
  const look = c.heroes[heroId]?.look ?? {};
  const key = `hero:${look.skin}:${look.hairColor}:${layers.join(',')}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const maps: Record<string, Map<number, Rgb>> = {};
      let out: Uint8ClampedArray | null = null;
      let w = 0, h = 0;
      for (const name of layers) {
        const src = await loadPixels(name);
        if (!src) continue;
        if (!out) {
          out = new Uint8ClampedArray(src.w * src.h * 4);
          w = src.w;
          h = src.h;
        }
        if (src.w !== w || src.h !== h) continue;
        const data = new Uint8ClampedArray(src.data);
        const rc = manifest.sheets[name].recolor;
        if (rc) {
          const target = rc.material === 'body' ? manifest.skinTones[look.skin] : manifest.hairColors[look.hairColor];
          const mk = `${rc.material}:${rc.from}`;
          maps[mk] ??= paletteMap(rc.material, rc.from, target);
          recolor(data, maps[mk]);
        }
        blitOver(out, data);
      }
      return out ? toSheet(out, w, h, layers[0]) : null;
    })();
    cache.set(key, p);
  }
  return p;
}

export function enemySheet(id: string): Promise<Sheet | null> {
  const name = manifest.enemies[id] ?? id;
  const key = `enemy:${name}`;
  let p = cache.get(key);
  if (!p) {
    p = loadPixels(name).then((src) => (src ? toSheet(src.data, src.w, src.h, name) : null));
    cache.set(key, p);
  }
  return p;
}

export function hasEnemySprite(id: string): boolean {
  return !!manifest.sheets[manifest.enemies[id] ?? id];
}

function tagRange(sheet: Sheet, tag: string) {
  return sheet.tags[tag] ?? sheet.tags.idle ?? { from: 0, to: 0 };
}

export function tagDuration(sheet: Sheet, tag: string): number {
  const tg = tagRange(sheet, tag);
  let total = 0;
  for (let i = tg.from; i <= tg.to; i++) total += sheet.durations[i] ?? 100;
  return total;
}

/** Frame index for a tag at time t (ms since the tag started). Non-looping tags hold their last frame. */
export function frameAt(sheet: Sheet, tag: string, t: number, loop: boolean): number {
  const tg = tagRange(sheet, tag);
  const total = tagDuration(sheet, tag);
  let time = loop ? t % total : Math.min(t, total - 1);
  for (let i = tg.from; i <= tg.to; i++) {
    time -= sheet.durations[i] ?? 100;
    if (time < 0) return i;
  }
  return tg.to;
}

/** Draws a frame with its feet at (x, y). */
export function drawFrame(ctx: CanvasRenderingContext2D, sheet: Sheet, frame: number, x: number, y: number, flip = false) {
  const F = sheet.frame;
  const [ax, ay] = sheet.anchor;
  if (flip) {
    ctx.save();
    ctx.translate(Math.round(x) + ax, Math.round(y) - ay);
    ctx.scale(-1, 1);
    ctx.drawImage(sheet.canvas, frame * F, 0, F, F, 0, 0, F, F);
    ctx.restore();
  } else ctx.drawImage(sheet.canvas, frame * F, 0, F, F, Math.round(x) - ax, Math.round(y) - ay, F, F);
}
