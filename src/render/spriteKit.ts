// Shared sprite types and pure RGBA helpers. Used by tools/gen-sprites.ts (Node) and the runtime compositor.
import { COLORS, hexToRgb, type ColorName } from './palette.ts';

const FRAME = 32;

/** Procedural beast sheets (32 px puppets, doubled when exported): animation tags. LPC sheets carry their own tags. */
export const TAGS: { name: string; from: number; to: number }[] = [
  { name: 'idle', from: 0, to: 1 },
  { name: 'attack', from: 2, to: 4 },
  { name: 'shoot', from: 5, to: 7 },
  { name: 'cast', from: 8, to: 10 },
  { name: 'hit', from: 11, to: 11 },
  { name: 'block', from: 12, to: 12 },
  { name: 'dodge', from: 13, to: 14 },
  { name: 'death', from: 15, to: 17 },
];


export type Rgb = [number, number, number];
const key = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;

/** Replaces exact RGB matches in place. */
export function recolor(data: Uint8Array | Uint8ClampedArray, map: Map<number, Rgb>): void {
  if (!map.size) return;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const to = map.get(key(data[i], data[i + 1], data[i + 2]));
    if (to) {
      data[i] = to[0];
      data[i + 1] = to[1];
      data[i + 2] = to[2];
    }
  }
}

/** Copies opaque pixels of src over dst (same size). */
export function blitOver(dst: Uint8Array | Uint8ClampedArray, src: Uint8Array | Uint8ClampedArray): void {
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3] === 0) continue;
    dst[i] = src[i];
    dst[i + 1] = src[i + 1];
    dst[i + 2] = src[i + 2];
    dst[i + 3] = 255;
  }
}

/** Adds a 1-px outline (4-neighbourhood) around opaque pixels, never across frame borders. */
export function outline(data: Uint8Array | Uint8ClampedArray, w: number, h: number, color: ColorName = 'ink', frameW = FRAME): void {
  const [r, g, b] = hexToRgb(COLORS[color]);
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = data[i * 4 + 3] ? 1 : 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      const fx = x % frameW;
      const n = (fx > 0 && solid[i - 1]) || (fx < frameW - 1 && solid[i + 1]) || (y > 0 && solid[i - w]) || (y < h - 1 && solid[i + w]);
      if (n) data.set([r, g, b, 255], i * 4);
    }
}

/** Aseprite "array" JSON export format (subset we read and write). */
export interface AseSheet {
  frames: { filename: string; frame: { x: number; y: number; w: number; h: number }; duration: number }[];
  meta: { image: string; size: { w: number; h: number }; frameTags: { name: string; from: number; to: number; direction: string }[] };
}

export interface SpriteManifest {
  version: number;
  /** hero look -> LPC palette variant */
  skinTones: Record<string, string>;
  hairColors: Record<string, string>;
  /** LPC palettes by material (body, hair): variant -> colours, index-aligned between variants */
  palettes: Record<string, Record<string, string[]>>;
  /** animation layouts shared by many sheets */
  layouts: Record<string, { tags: { name: string; from: number; to: number }[]; durations: number[] }>;
  sheets: Record<string, { file: string; layout: string; frame: number; anchor: [number, number]; z?: number; recolor?: { material: string; from: string } }>;
  /** "<kind>:<id>:<m|f>" -> layer sheet names, e.g. "armor:gambeson:f" */
  parts: Record<string, string[]>;
  /** enemy id -> sheet name */
  enemies: Record<string, string>;
}
