// Procedural event-card backdrops in the game palette: sky by time of day, landscape by scene, weather overlay.
// Motif sprites (people, monsters, props) are drawn on top later (stage 5).
import { COLORS, type ColorName } from './palette.ts';
import type { TimeOfDay, Weather } from '../engine/types.ts';
import { Rng } from '../engine/rng.ts';

export const SCENE_W = 160;
export const SCENE_H = 90;

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

type Ctx = CanvasRenderingContext2D;

function px(ctx: Ctx, x: number, y: number, c: ColorName, w = 1, h = 1) {
  ctx.fillStyle = COLORS[c];
  ctx.fillRect(x, y, w, h);
}

/** Vertical gradient through a list of palette colours with ordered dithering. */
function ditherBands(ctx: Ctx, x0: number, y0: number, w: number, h: number, stops: ColorName[]) {
  const n = stops.length - 1;
  for (let y = 0; y < h; y++) {
    const t = (y / Math.max(1, h - 1)) * n;
    const i = Math.min(n - 1, Math.floor(t));
    const f = t - i;
    for (let x = 0; x < w; x++) {
      const threshold = (BAYER4[((y + y0) & 3) * 4 + ((x + x0) & 3)] + 0.5) / 16;
      px(ctx, x0 + x, y0 + y, f > threshold ? stops[i + 1] : stops[i]);
    }
  }
}

const SKIES: Record<TimeOfDay, ColorName[]> = {
  morning: ['blue', 'sky', 'ice', 'cream'],
  day: ['blue', 'sky', 'sky', 'ice'],
  evening: ['night', 'plum', 'red', 'ember'],
  night: ['ink', 'night', 'navy', 'slate'],
};

/** Silhouette line from 1D value noise. */
function ridge(rng: Rng, w: number, base: number, amp: number, step: number): number[] {
  const pts: number[] = [];
  let v = rng.next();
  const knots: number[] = [];
  for (let i = 0; i <= Math.ceil(w / step) + 1; i++) knots.push(rng.next());
  for (let x = 0; x < w; x++) {
    const k = x / step;
    const i = Math.floor(k);
    const f = k - i;
    const s = f * f * (3 - 2 * f);
    v = knots[i] * (1 - s) + knots[i + 1] * s;
    pts.push(Math.round(base - v * amp));
  }
  return pts;
}

function fillBelow(ctx: Ctx, line: number[], bottom: number, c: ColorName) {
  for (let x = 0; x < line.length; x++) px(ctx, x, line[x], c, 1, bottom - line[x]);
}

interface SceneOpts {
  scene: string;
  time: TimeOfDay;
  weather: Weather;
  seed?: string;
}

export function drawScene(ctx: Ctx, o: SceneOpts): void {
  const W = SCENE_W, H = SCENE_H;
  const night = o.scene.endsWith('_night') || o.time === 'night';
  const time: TimeOfDay = night ? 'night' : o.time;
  const kind = o.scene.replace(/_night$/, '');
  const rng = new Rng(hash(o.scene + (o.seed ?? '')));
  const horizon = 52;

  // sky
  let sky = SKIES[time];
  if (o.weather === 'storm' || o.weather === 'rain') sky = night ? ['ink', 'night', 'slate', 'stone'] : ['slate', 'stone', 'ash', 'mist'];
  if (o.weather === 'fog') sky = night ? ['night', 'slate', 'stone', 'ash'] : ['ash', 'mist', 'mist', 'bone'];
  if (o.weather === 'ash' || kind === 'volcano') sky = night ? ['ink', 'blood', 'red', 'ember'] : ['slate', 'stone', 'tan', 'orange'];
  if (o.weather === 'snow') sky = night ? ['ink', 'navy', 'blue', 'stone'] : ['stone', 'mist', 'bone', 'parchment'];
  ditherBands(ctx, 0, 0, W, horizon + 6, sky);

  if (night && (o.weather === 'clear' || o.weather === 'snow')) {
    for (let i = 0; i < 28; i++) px(ctx, rng.int(0, W - 1), rng.int(0, horizon - 14), rng.chance(30) ? 'gold' : 'bone');
    px(ctx, 122, 10, 'bone', 6, 6);
    px(ctx, 121, 11, 'bone', 8, 4);
    px(ctx, 124, 11, 'mist', 2, 2);
  } else if (time === 'morning' || time === 'day') {
    if (o.weather === 'clear') {
      const sx = time === 'morning' ? 28 : 110;
      const sy = time === 'morning' ? horizon - 12 : 12;
      px(ctx, sx, sy, 'gold', 8, 6);
      px(ctx, sx + 1, sy - 1, 'gold', 6, 8);
    }
  } else if (time === 'evening' && o.weather === 'clear') {
    px(ctx, 70, horizon - 6, 'orange', 12, 6);
    px(ctx, 71, horizon - 7, 'gold', 10, 4);
  }

  // landscape
  const far: ColorName = night ? 'night' : time === 'evening' ? 'plum' : 'stone';
  const mid: ColorName = night ? 'ink' : 'slate';
  switch (kind) {
    case 'moor': {
      fillBelow(ctx, ridge(rng, W, horizon - 2, 6, 14), horizon + 2, far);
      // dead trees on the far bank
      for (let i = 0; i < 5; i++) {
        const x = rng.int(4, W - 6);
        px(ctx, x, horizon - 12, mid, 1, 12);
        px(ctx, x - 2, horizon - 9, mid, 2, 1);
        px(ctx, x + 1, horizon - 7, mid, 3, 1);
      }
      ditherBands(ctx, 0, horizon, W, H - horizon, night ? ['night', 'ink', 'ink'] : ['ash', 'slate', 'night']);
      // water reflections
      for (let i = 0; i < 18; i++) px(ctx, rng.int(0, W - 8), rng.int(horizon + 4, H - 4), night ? 'navy' : 'stone', rng.int(3, 9), 1);
      // reeds in the foreground
      for (let x = 0; x < W; x += rng.int(1, 3)) {
        if (rng.chance(45)) {
          const h = rng.int(4, 16);
          px(ctx, x, H - h, night ? 'pine' : 'moss', 1, h);
          if (rng.chance(30)) px(ctx, x, H - h - 2, night ? 'bark' : 'wood', 1, 2);
        }
      }
      break;
    }
    case 'forest': {
      fillBelow(ctx, ridge(rng, W, horizon - 4, 8, 20), H, night ? 'night' : 'pine');
      for (let i = 0; i < 16; i++) {
        const x = rng.int(-4, W);
        const h = rng.int(20, 44);
        const base = rng.int(horizon + 6, H + 6);
        for (let y = 0; y < h; y++) {
          const half = Math.floor((y / h) * 7) + 1;
          px(ctx, x - half, base - h + y, night ? 'ink' : rng.chance(10) ? 'green' : 'pine', half * 2 + 1, 1);
        }
        px(ctx, x, base, night ? 'ink' : 'bark', 1, 4);
      }
      ditherBands(ctx, 0, H - 10, W, 10, night ? ['ink', 'ink'] : ['pine', 'ink']);
      break;
    }
    case 'snow': {
      fillBelow(ctx, ridge(rng, W, horizon - 6, 22, 26), H, night ? 'navy' : 'mist');
      fillBelow(ctx, ridge(rng, W, horizon - 2, 10, 18), H, night ? 'blue' : 'bone');
      ditherBands(ctx, 0, horizon + 6, W, H - horizon - 6, night ? ['blue', 'navy'] : ['parchment', 'ice']);
      for (let i = 0; i < 8; i++) {
        const x = rng.int(0, W);
        px(ctx, x, rng.int(horizon + 10, H - 6), night ? 'navy' : 'ice', rng.int(6, 16), 1);
      }
      break;
    }
    case 'volcano': {
      const peak = ridge(rng, W, horizon, 26, 40);
      fillBelow(ctx, peak, H, night ? 'ink' : 'night');
      const top = peak.indexOf(Math.min(...peak));
      for (let y = 0; y < 18; y++) px(ctx, top - 1 + rng.int(-1, 1), peak[top] + y, y < 6 ? 'gold' : 'ember', 2, 1);
      fillBelow(ctx, ridge(rng, W, horizon + 14, 8, 12), H, 'slate');
      for (let i = 0; i < 10; i++) px(ctx, rng.int(0, W - 10), rng.int(horizon + 16, H - 2), rng.chance(50) ? 'blood' : 'red', rng.int(4, 10), 1);
      break;
    }
    case 'ashland': {
      fillBelow(ctx, ridge(rng, W, horizon, 4, 30), H, night ? 'night' : 'stone');
      // ruined towers of Aldenfall
      for (let i = 0; i < 6; i++) {
        const x = 20 + i * 22 + rng.int(-4, 4);
        const h = rng.int(10, 30);
        px(ctx, x, horizon - h, mid, rng.int(4, 7), h);
        if (rng.chance(60)) px(ctx, x + 1, horizon - h - 3, mid, 2, 3);
      }
      ditherBands(ctx, 0, horizon + 2, W, H - horizon - 2, night ? ['night', 'ink'] : ['ash', 'stone', 'slate']);
      break;
    }
    case 'fields':
    case 'road':
    default: {
      fillBelow(ctx, ridge(rng, W, horizon - 2, 10, 30), H, night ? 'night' : time === 'evening' ? 'plum' : 'green');
      fillBelow(ctx, ridge(rng, W, horizon + 8, 8, 22), H, night ? 'ink' : 'moss');
      ditherBands(ctx, 0, horizon + 14, W, H - horizon - 14, night ? ['ink', 'ink'] : ['moss', 'green', 'pine']);
      // road narrowing to the horizon
      for (let y = horizon + 10; y < H; y++) {
        const t = (y - horizon - 10) / (H - horizon - 10);
        const half = Math.round(2 + t * 26);
        const cx = 80 + Math.round(Math.sin(t * 2.2) * 10);
        px(ctx, cx - half, y, night ? 'bark' : 'straw', half * 2, 1);
        if (rng.chance(25)) px(ctx, cx - half + rng.int(0, half * 2), y, night ? 'umber' : 'wood');
      }
      // hedges
      for (let i = 0; i < 6; i++) px(ctx, rng.int(0, W - 20), rng.int(horizon + 10, horizon + 24), night ? 'ink' : 'pine', rng.int(8, 22), 3);
      break;
    }
  }

  // weather overlay
  const wr = new Rng(hash(o.weather + o.scene));
  if (o.weather === 'rain' || o.weather === 'storm') {
    const n = o.weather === 'storm' ? 140 : 70;
    for (let i = 0; i < n; i++) {
      const x = wr.int(0, W), y = wr.int(-4, H);
      for (let k = 0; k < 4; k++) px(ctx, x - k, y + k * 2, night ? 'stone' : 'ice');
    }
  } else if (o.weather === 'snow') {
    for (let i = 0; i < 90; i++) px(ctx, wr.int(0, W - 1), wr.int(0, H - 1), 'parchment');
  } else if (o.weather === 'ash') {
    for (let i = 0; i < 70; i++) px(ctx, wr.int(0, W - 1), wr.int(0, H - 1), wr.chance(20) ? 'ember' : 'ash');
  } else if (o.weather === 'fog') {
    for (let y = horizon - 8; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const band = Math.sin(y * 0.35 + x * 0.04) * 0.5 + 0.5;
        if (band > 0.55 && BAYER4[(y & 3) * 4 + (x & 3)] < 6) px(ctx, x, y, night ? 'stone' : 'bone');
      }
    }
  }
}
