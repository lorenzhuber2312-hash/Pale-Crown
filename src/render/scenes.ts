// Scene backdrops for event cards, the title and battles. The art comes from assets/backdrops
// (CraftPix battlegrounds, built by tools/gen-backdrops.ts) at 1 art pixel = 1 game pixel.
// Time of day is a colour grade, weather an animated pixel overlay in the game palette.
import manifest from '../../assets/backdrops/manifest.json';
import { COLORS, type ColorName } from './palette.ts';
import type { TimeOfDay, Weather } from '../engine/types.ts';
import { Rng } from '../engine/rng.ts';

export const SCENE_W = 270;
export const SCENE_H = 135;
const ART_H = manifest.height;

const urls = import.meta.glob('../../assets/backdrops/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const images = new Map<string, HTMLImageElement>();

interface SceneEntry { file: string; stage: { x: number }; fx: { kind: string; file: string }[] }
const SCENES = manifest.scenes as Record<string, SceneEntry>;

function image(file: string): HTMLImageElement | undefined {
  return images.get(file);
}

/** Loads all backdrop images; call once before the first screen. */
export async function preloadScenes(): Promise<void> {
  await Promise.all(Object.entries(urls).map(([path, url]) => new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = url;
    images.set(path.split('/').pop()!, img);
  })));
}

export interface SceneOpts {
  scene: string;
  time: TimeOfDay;
  weather: Weather;
  seed?: string;
}

/** Which part of the 480×270 art a view shows: battles keep the ground, cards the horizon. */
export type SceneFrame = 'card' | 'battle';

function crop(entry: SceneEntry, _w: number, h: number, frame: SceneFrame): [number, number] {
  const sy = frame === 'battle' ? Math.min(ART_H - h, 62) : 22;
  return [entry.stage.x, sy];
}

function resolve(o: SceneOpts): { entry: SceneEntry; night: boolean; time: TimeOfDay } {
  const night = o.scene.endsWith('_night') || o.time === 'night';
  const kind = o.scene.replace(/_night$/, '');
  return { entry: SCENES[kind] ?? SCENES.road, night, time: night ? 'night' : o.time };
}

const GRADES: Record<TimeOfDay, { color: string; alpha: number }[]> = {
  morning: [{ color: '#f2dcc4', alpha: 1 }],
  day: [],
  evening: [{ color: '#e6b296', alpha: 0.65 }],
  night: [{ color: '#8492c2', alpha: 1 }],
};

function weatherGrade(weather: Weather): { color: string; alpha: number }[] {
  if (weather === 'rain' || weather === 'storm') return [{ color: '#a9b4c0', alpha: weather === 'storm' ? 0.9 : 0.6 }];
  if (weather === 'fog') return [{ color: '#c9cdc8', alpha: 0.35 }];
  if (weather === 'ash') return [{ color: '#c7a48c', alpha: 0.5 }];
  return [];
}

/** Backdrop with time-of-day and weather grade, without particles. */
export function drawSceneBase(ctx: CanvasRenderingContext2D, o: SceneOpts, w = SCENE_W, h = SCENE_H, frame: SceneFrame = 'card'): void {
  const { entry, time } = resolve(o);
  const img = image(entry.file);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, w, h);
  if (img?.complete && img.naturalWidth) {
    const [sx, sy] = crop(entry, w, h, frame);
    ctx.drawImage(img, sx, sy, w, h, 0, 0, w, h);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  for (const g of [...GRADES[time], ...weatherGrade(o.weather)]) {
    ctx.globalAlpha = g.alpha;
    ctx.fillStyle = g.color;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

/** Animated extras of a scene (fireflies), `t` in ms. */
export function drawSceneFx(ctx: CanvasRenderingContext2D, o: SceneOpts, t: number, w = SCENE_W, h = SCENE_H, frame: SceneFrame = 'card'): void {
  const { entry, night } = resolve(o);
  const [sx, sy] = crop(entry, w, h, frame);
  for (const fx of entry.fx) {
    const img = image(fx.file);
    if (!img?.naturalWidth) continue;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (night ? 0.9 : 0.55) * (0.6 + 0.4 * Math.sin(t / 700));
    ctx.drawImage(img, sx, sy - Math.round(Math.sin(t / 1300) * 2), w, h, 0, 0, w, h);
    ctx.restore();
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Weather particles, 1 px like the art. `t` in ms; t = 0 gives a still image. */
export function drawWeather(ctx: CanvasRenderingContext2D, o: SceneOpts, t: number, w = SCENE_W, h = SCENE_H): void {
  const { night } = resolve(o);
  const rng = new Rng(hash(o.weather + o.scene));
  const px = (x: number, y: number, c: ColorName, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = COLORS[c];
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  };
  const wrap = (v: number, m: number) => ((v % m) + m) % m;
  ctx.save();
  if (o.weather === 'rain' || o.weather === 'storm') {
    const n = o.weather === 'storm' ? 160 : 90;
    for (let i = 0; i < n; i++) {
      const x0 = rng.int(0, w + 40), y0 = rng.int(0, h), speed = 0.28 + rng.next() * 0.12;
      const y = wrap(y0 + t * speed, h + 12) - 6;
      const x = wrap(x0 - (y - y0) * 0.35, w + 40) - 20;
      for (let k = 0; k < 4; k++) px(x - k * 0.5, y + k, night ? 'stone' : 'ice', 0.55);
    }
    if (o.weather === 'storm' && t > 0 && wrap(t, 7000) < 90) {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = COLORS.parchment;
      ctx.fillRect(0, 0, w, h);
    }
  } else if (o.weather === 'snow') {
    for (let i = 0; i < 110; i++) {
      const x0 = rng.int(0, w), y0 = rng.int(0, h), speed = 0.015 + rng.next() * 0.02, sway = rng.next() * 6;
      const y = wrap(y0 + t * speed, h + 4) - 2;
      px(wrap(x0 + Math.sin(t / 900 + i) * sway, w), y, 'parchment', rng.chance(30) ? 0.6 : 0.95);
    }
  } else if (o.weather === 'ash') {
    for (let i = 0; i < 80; i++) {
      const x0 = rng.int(0, w), y0 = rng.int(0, h), speed = 0.008 + rng.next() * 0.015;
      const ember = rng.chance(18);
      px(wrap(x0 + t * 0.01 + Math.sin(t / 1100 + i) * 3, w), wrap(y0 + t * speed, h), ember ? 'ember' : 'ash', ember ? 0.9 : 0.7);
    }
  } else if (o.weather === 'fog') {
    // soft drifting banks: rows with smoothly varying alpha, no dithering
    const drift = t * 0.006;
    ctx.fillStyle = COLORS[night ? 'stone' : 'bone'];
    for (let y = Math.floor(h * 0.3); y < h; y++) {
      const depth = (y - h * 0.3) / (h * 0.7);
      for (let x = 0; x < w; x += 6) {
        const v = Math.sin(y * 0.11 + (x + drift) * 0.021) + Math.sin(y * 0.05 - (x - drift * 0.6) * 0.013);
        const a = Math.max(0, v - 0.2) * 0.1 * (0.4 + depth);
        if (a <= 0.01) continue;
        ctx.globalAlpha = Math.min(0.28, a);
        ctx.fillRect(x, y, 6, 1);
      }
    }
  }
  ctx.restore();
}

/** Still scene for cards and the title. */
export function drawScene(ctx: CanvasRenderingContext2D, o: SceneOpts, w = SCENE_W, h = SCENE_H): void {
  drawSceneBase(ctx, o, w, h, 'card');
  drawSceneFx(ctx, o, 0, w, h, 'card');
  drawWeather(ctx, o, 0, w, h);
}
