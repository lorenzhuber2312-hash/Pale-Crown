// The Willow Mother boss: a dead LPC tree (tools/creatures.yaml, source "trees") read as a figure –
// upper trunk = head, branches = arms, root flare = skirt. Hand-placed details are drawn 1:1 in
// the LPC manner (dark outline, 2-3 tone shading): hanging willow/reed hair, three cocoons with
// sleeping children, a face with glowing eyes. Animation only moves whole pixel rows (shear) or
// sinks the figure, so no pixel is ever scaled.
import { Rgba } from './lpc.ts';

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const C = {
  outline: hex('#12140f'),
  reedDark: hex('#1f2a1c'),
  reed: hex('#2f3d27'),
  reedLight: hex('#4f5c38'),
  silkDark: hex('#4a4639'),
  silk: hex('#7a7562'),
  silkLight: hex('#a39d84'),
  skin: hex('#b89a80'),
  hollow: hex('#0d0b14'),
  eyeDim: hex('#6b8f4a'),
  eye: hex('#a8b86b'),
  eyeHot: hex('#e4ecb0'),
  glow: hex('#3f5532'),
};

/** face position in the cropped tree (head = upper trunk just below the fork) */
const EYES: [number, number][] = [[38, 41], [43, 41]];
const MOUTH: [number, number] = [40, 46];
/** cocoons: anchor on a branch underside (x, y in the crop) and thread length */
const COCOONS = [
  { x: 9, y: 76, thread: 4 },
  { x: 22, y: 77, thread: 9 },
  { x: 74, y: 49, thread: 6 },
];

interface Pose {
  /** horizontal shift of the top row in px (rows below shift less) */
  lean: number;
  /** extra sway of hanging hair and cocoons */
  sway: number;
  sink: number;
  eyes: 'off' | 'dim' | 'lit' | 'hot';
  mouth: boolean;
  glow: boolean;
}

/** deterministic hash for strand lengths */
const h = (n: number) => {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 15;
  return (x % 1000) / 1000;
};

class Canvas {
  readonly img: Rgba;
  constructor(w: number, hgt: number) {
    this.img = new Rgba(w, hgt);
  }
  set(x: number, y: number, c: RGB) {
    const { img } = this;
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
    const i = (y * img.w + x) * 4;
    img.data[i] = c[0];
    img.data[i + 1] = c[1];
    img.data[i + 2] = c[2];
    img.data[i + 3] = 255;
  }
  opaque(x: number, y: number) {
    const { img } = this;
    return x >= 0 && y >= 0 && x < img.w && y < img.h && img.data[(y * img.w + x) * 4 + 3] > 0;
  }
}

/** Willow hair anchors: undersides of branches in the upper half, away from the face. */
function hairAnchors(base: Rgba): { x: number; y: number; len: number }[] {
  const out: { x: number; y: number; len: number }[] = [];
  const op = (x: number, y: number) => x >= 0 && y >= 0 && x < base.w && y < base.h && base.data[(y * base.w + x) * 4 + 3] >= 128;
  for (let x = 1; x < base.w - 1; x += 2) {
    if (x > 32 && x < 50) continue; // keep the head and face clear
    for (let y = 8; y < 82; y++) {
      if (!op(x, y) || op(x, y + 1) || op(x, y + 2)) continue;
      const len = 9 + Math.floor(h(x * 131 + y) * 26);
      out.push({ x, y: y + 1, len });
      break;
    }
  }
  return out;
}

/** shift of row y for a lean (top moves most, the skirt stays planted) */
function rowShift(y: number, H: number, lean: number) {
  const t = Math.max(0, 1 - y / (H * 0.72));
  return Math.round(lean * t * t);
}

function drawPose(base: Rgba, F: number, p: Pose): Rgba {
  const cv = new Canvas(F, F);
  const ox = Math.floor((F - base.w) / 2);
  const oy = F - base.h + p.sink;
  const at = (x: number, y: number): [number, number] => [ox + x + rowShift(y, base.h, p.lean), oy + y];
  // trunk and branches, row by row
  for (let y = 0; y < base.h; y++)
    for (let x = 0; x < base.w; x++) {
      const s = (y * base.w + x) * 4;
      if (base.data[s + 3] < 128) continue;
      const [tx, ty] = at(x, y);
      if (ty >= F) continue;
      cv.set(tx, ty, [base.data[s], base.data[s + 1], base.data[s + 2]]);
    }
  // hanging willow hair: 1 px strands with a darker outline side, swinging more towards the tip
  for (const a of hairAnchors(base)) {
    const len = p.sink > 40 ? Math.max(2, a.len - (p.sink >> 3)) : a.len;
    for (let d = 0; d < len; d++) {
      const swing = Math.round((p.sway + p.lean * 0.25) * (d / len) * 2) + (h(a.x * 7 + d) > 0.85 ? 1 : 0) * Math.sign(p.sway || 1);
      const [bx, by] = at(a.x, a.y);
      const x = bx + swing, y = by + d;
      if (y >= F) break;
      const tip = d >= len - 2;
      cv.set(x, y, tip ? C.reedDark : d % 5 === 2 ? C.reedLight : C.reed);
      if (!tip && !cv.opaque(x + 1, y)) cv.set(x + 1, y, C.reedDark);
    }
  }
  // cocoons with a sleeping child's face at the opening
  for (const c of COCOONS) {
    const [bx, by] = at(c.x, c.y);
    const sw = Math.round(p.sway * 0.7);
    for (let d = 0; d < c.thread; d++) cv.set(bx + Math.round((sw * d) / c.thread), by + d, C.silkDark);
    const cx = bx + sw, cy = by + c.thread;
    // 7×11 pod
    const rows = [2, 3, 3, 3, 3, 3, 3, 2, 2, 1, 0];
    rows.forEach((r, i) => {
      for (let dx = -r; dx <= r; dx++) {
        const edge = dx === -r || dx === r || i === rows.length - 1;
        const col = edge ? C.outline : dx < -r + 2 ? C.silkLight : dx > 0 ? C.silkDark : C.silk;
        cv.set(cx + dx, cy + i, col);
      }
      if (r > 0) {
        cv.set(cx - r - 1, cy + i, C.outline);
        cv.set(cx + r + 1, cy + i, C.outline);
      }
    });
    cv.set(cx, cy - 1, C.outline);
    // face in the opening: two closed eyes as a darker line on pale skin
    cv.set(cx - 1, cy + 2, C.skin);
    cv.set(cx, cy + 2, C.skin);
    cv.set(cx + 1, cy + 2, C.skin);
    cv.set(cx - 1, cy + 3, C.skin);
    cv.set(cx, cy + 3, C.silkDark);
    cv.set(cx + 1, cy + 3, C.skin);
    // silk bands
    for (const i of [5, 8]) for (let dx = -1; dx <= 1; dx++) cv.set(cx + dx, cy + i, C.silkDark);
    if (p.glow) for (const [dx, dy] of [[-4, 4], [4, 5], [0, 12]]) cv.set(cx + dx, cy + dy, C.eye);
  }
  // face
  for (const [ex, ey] of EYES) {
    const [x, y] = at(ex, ey);
    if (y >= F) continue;
    if (p.eyes === 'off') {
      cv.set(x, y, C.hollow);
      cv.set(x + 1, y, C.hollow);
      continue;
    }
    const core = p.eyes === 'hot' ? C.eyeHot : p.eyes === 'lit' ? C.eye : C.eyeDim;
    cv.set(x, y, core);
    cv.set(x + 1, y, p.eyes === 'dim' ? C.eyeDim : C.eye);
    cv.set(x, y - 1, C.hollow);
    cv.set(x + 1, y - 1, C.hollow);
    if (p.eyes === 'hot') {
      cv.set(x - 1, y, C.glow);
      cv.set(x + 2, y, C.glow);
      cv.set(x, y + 1, C.glow);
    }
  }
  const [mx, my] = at(MOUTH[0], MOUTH[1]);
  if (my < F) {
    cv.set(mx, my, C.hollow);
    cv.set(mx + 1, my, C.hollow);
    if (p.mouth) for (let dy = 1; dy <= 3; dy++) for (let dx = 0; dx <= 1; dx++) cv.set(mx + dx, my + dy, C.hollow);
  }
  return cv.img;
}

export interface RigOut {
  frames: Rgba[];
  tags: { name: string; count: number; ms: number }[];
}

/** idle sway, attack (rear back and lash forward), cast (song), hit, death (sinks into the bog) */
export function willowMother(base: Rgba, F: number): RigOut {
  const P = (o: Partial<Pose>): Pose => ({ lean: 0, sway: 0, sink: 0, eyes: 'dim', mouth: false, glow: false, ...o });
  const seq: { name: string; ms: number; poses: Pose[] }[] = [
    { name: 'idle', ms: 260, poses: [P({ sway: 0 }), P({ lean: 1, sway: 1 }), P({ lean: 1, sway: 2 }), P({ sway: 1 }), P({ lean: -1, sway: -1 }), P({ lean: -1, sway: -2 })] },
    {
      name: 'attack', ms: 90, poses: [
        P({ lean: -3, sway: -3, eyes: 'lit' }), P({ lean: -5, sway: -4, eyes: 'hot' }), P({ lean: 2, sway: -3, eyes: 'hot', mouth: true }),
        P({ lean: 8, sway: -2, eyes: 'hot', mouth: true }), P({ lean: 10, sway: 1, eyes: 'hot', mouth: true }), P({ lean: 5, sway: 3, eyes: 'lit' }), P({ lean: 1, sway: 1 }),
      ],
    },
    {
      name: 'cast', ms: 170, poses: [
        P({ lean: -1, eyes: 'lit' }), P({ lean: -2, sway: -1, eyes: 'hot', mouth: true }), P({ lean: -2, sway: 1, eyes: 'hot', mouth: true, glow: true }),
        P({ lean: -1, sway: 2, eyes: 'hot', mouth: true, glow: true }), P({ sway: -1, eyes: 'hot', mouth: true, glow: true }), P({ sway: 0, eyes: 'lit' }),
      ],
    },
    { name: 'hit', ms: 200, poses: [P({ lean: -4, sway: -3, eyes: 'off' })] },
    {
      name: 'death', ms: 160, poses: [
        P({ lean: -4, sway: -3, eyes: 'hot', mouth: true }), P({ lean: -2, sway: 2, eyes: 'lit', mouth: true, sink: 6 }), P({ lean: 1, sway: 3, eyes: 'dim', mouth: true, sink: 18 }),
        P({ lean: 2, sway: 2, eyes: 'off', sink: 36 }), P({ lean: 2, eyes: 'off', sink: 60 }), P({ lean: 1, eyes: 'off', sink: 90 }), P({ eyes: 'off', sink: 124 }), P({ eyes: 'off', sink: 160 }),
      ],
    },
  ];
  return {
    frames: seq.flatMap((s) => s.poses.map((p) => drawPose(base, F, p))),
    tags: seq.map((s) => ({ name: s.name, count: s.poses.length, ms: s.ms })),
  };
}

export const RIGS: Record<string, (base: Rgba, F: number) => RigOut> = { willow_mother: willowMother };
