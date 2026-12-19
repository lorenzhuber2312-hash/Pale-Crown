// Minimal RGBA image buffer + PNG writer for generated art.
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';
import { hexToRgb } from '../../src/render/palette.ts';

export class Img {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
  }
  set(x: number, y: number, hex: string | null) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    if (hex === null) {
      this.data[i + 3] = 0;
      return;
    }
    const [r, g, b] = hexToRgb(hex);
    this.data.set([r, g, b, 255], i);
  }
  rect(x: number, y: number, w: number, h: number, hex: string) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, hex);
  }
  /** nearest-neighbour upscale */
  scaled(f: number): Img {
    const out = new Img(this.w * f, this.h * f);
    for (let y = 0; y < out.h; y++)
      for (let x = 0; x < out.w; x++) {
        const s = ((Math.floor(y / f) * this.w) + Math.floor(x / f)) * 4;
        out.data.set(this.data.subarray(s, s + 4), (y * out.w + x) * 4);
      }
    return out;
  }
  save(path: string) {
    const png = new PNG({ width: this.w, height: this.h });
    png.data = Buffer.from(this.data);
    writeFileSync(path, PNG.sync.write(png));
  }
}

/** Draws an ASCII map: each char maps to a hex colour ('.' = transparent). */
export function drawMap(img: Img, ox: number, oy: number, rows: string[], colors: Record<string, string>) {
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '.' && ch !== ' ' && colors[ch]) img.set(ox + x, oy + y, colors[ch]);
  }));
}
