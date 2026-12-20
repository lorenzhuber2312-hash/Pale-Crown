// Colour grades shared by the backdrop and creature generators (tools/backdrops.yaml, tools/creatures.yaml).
// A grade is a list of per-pixel operations on RGBA float or byte data.

export interface Where { hue?: [number, number]; minSat?: number; maxSat?: number; minLight?: number; maxLight?: number }
export type GradeOp =
  | { op: 'hsl'; where?: Where; setHue?: number; hueShift?: number; sat?: number; satAdd?: number; light?: number; lightAdd?: number }
  | { op: 'ramp'; where?: Where; colors: string[] };

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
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

export const hex = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];

export function matches(w: Where | undefined, h: number, s: number, l: number): boolean {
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
export function grade(px: Float32Array | Uint8Array, ops: GradeOp[]) {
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
