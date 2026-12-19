// Battle canvas: side view, hero left, enemies right. Draws sprites, VFX, damage numbers and defense cues.
// Knows nothing about rules: the battle screen tells it what to animate.
import { createPixelView, type PixelView } from './pixelCanvas.ts';
import { drawScene, SCENE_W } from './scenes.ts';
import { COLORS, type ColorName } from './palette.ts';
import { drawFrame, frameAt, tagDuration, type Sheet } from './sprites.ts';

/** Visual height of a sprite: feet to the top of frame 0. */
function spriteHeight(sheet: Sheet): number {
  const c = sheet.canvas.getContext('2d', { willReadFrequently: true })!;
  const d = c.getImageData(0, 0, sheet.frame, sheet.frame).data;
  for (let y = 0; y < sheet.frame; y++) for (let x = 0; x < sheet.frame; x++) if (d[(y * sheet.frame + x) * 4 + 3]) return sheet.anchor[1] - y;
  return 40;
}

const flashCanvas = document.createElement('canvas');
/** Draws a frame as a solid light silhouette (hit flash). */
function drawFlash(ctx: CanvasRenderingContext2D, sheet: Sheet, frame: number, x: number, y: number, flip: boolean) {
  const F = sheet.frame;
  flashCanvas.width = F;
  flashCanvas.height = F;
  const f = flashCanvas.getContext('2d')!;
  f.clearRect(0, 0, F, F);
  f.drawImage(sheet.canvas, frame * F, 0, F, F, 0, 0, F, F);
  f.globalCompositeOperation = 'source-atop';
  f.fillStyle = COLORS.parchment;
  f.fillRect(0, 0, F, F);
  f.globalCompositeOperation = 'source-over';
  drawFrame(ctx, { ...sheet, canvas: flashCanvas, durations: sheet.durations }, 0, x, y, flip);
}
import type { DefensePlan, Quality } from '../engine/combat/defense.ts';

export const BATTLE_W = 216;
export const BATTLE_H = 156;
const GROUND = 140;

export interface Actor {
  sheet: Sheet | null;
  /** fallback colour block when a sprite is missing */
  color: ColorName;
  baseX: number;
  baseY: number;
  x: number;
  y: number;
  flip: boolean;
  tag: string;
  tagStart: number;
  loop: boolean;
  flashUntil: number;
  shakeUntil: number;
  dead: boolean;
  alpha: number;
  hp: number;
  maxHp: number;
  showBar: boolean;
  /** visual height above the feet, for centres, bars and numbers */
  height: number;
  move?: { fromX: number; toX: number; start: number; dur: number };
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  born: number;
  color: ColorName;
  size: number;
  gravity?: number;
}

interface Floater {
  text: string;
  x: number;
  y: number;
  born: number;
  color: ColorName;
}

interface Projectile {
  kind: 'arrow' | 'bolt';
  from: [number, number];
  to: [number, number];
  start: number;
  dur: number;
  color: ColorName;
  resolve: () => void;
}

interface Slash {
  x: number;
  y: number;
  born: number;
  color: ColorName;
  dir: 1 | -1;
}

export interface Cue {
  plan: DefensePlan;
  start: number;
  /** per-beat result once known (for colouring) */
  shown: (Quality | undefined)[];
  pressed: boolean;
}

// 3×5 digit font for damage numbers
const DIGITS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '011', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'], '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'], '+': ['000', '010', '111', '010', '000'], '-': ['000', '000', '111', '000', '000'],
  '!': ['010', '010', '010', '000', '010'],
};

const now = () => performance.now();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class BattleView {
  readonly view: PixelView;
  hero!: Actor;
  enemies: Actor[] = [];
  cue: Cue | null = null;
  private bg: HTMLCanvasElement;
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private projectiles: Projectile[] = [];
  private slashes: Slash[] = [];
  private raf = 0;
  private shakeScreenUntil = 0;
  private dimUntil = 0;
  running = false;

  constructor(scene: Parameters<typeof drawScene>[1]) {
    this.view = createPixelView(BATTLE_W, BATTLE_H, 'battle-view');
    // backdrop: event scene cropped to the centre, plus a darker ground strip
    this.bg = document.createElement('canvas');
    this.bg.width = BATTLE_W;
    this.bg.height = BATTLE_H;
    const g = this.bg.getContext('2d')!;
    const tmp = document.createElement('canvas');
    tmp.width = SCENE_W;
    tmp.height = 90;
    drawScene(tmp.getContext('2d')!, scene);
    g.imageSmoothingEnabled = false;
    // scene doubled: 108×78 of the 160×90 card art (bottom-aligned) fills the view
    const sw = BATTLE_W / 2, sh = BATTLE_H / 2;
    g.drawImage(tmp, (SCENE_W - sw) / 2, 90 - sh, sw, sh, 0, 0, BATTLE_W, BATTLE_H);
    g.fillStyle = COLORS.ink;
    g.globalAlpha = 0.3;
    g.fillRect(0, GROUND - 14, BATTLE_W, BATTLE_H - GROUND + 14);
    g.globalAlpha = 1;
  }

  setActors(hero: { sheet: Sheet | null; hp: number; maxHp: number }, enemies: { sheet: Sheet | null; hp: number; maxHp: number }[]) {
    const mk = (sheet: Sheet | null, x: number, y: number, flip: boolean, color: ColorName, hp: number, maxHp: number, showBar: boolean): Actor => ({
      sheet, color, baseX: x, baseY: y, x, y, flip, tag: 'idle', tagStart: now() - Math.random() * 800, loop: true,
      flashUntil: 0, shakeUntil: 0, dead: false, alpha: 1, hp, maxHp, showBar, height: sheet ? spriteHeight(sheet) : 40,
    });
    this.hero = mk(hero.sheet, 52, GROUND, false, 'peach', hero.hp, hero.maxHp, false);
    const slots: [number, number][][] = [[[158, GROUND]], [[146, GROUND - 8], [186, GROUND + 4]], [[136, GROUND - 10], [188, GROUND - 6], [164, GROUND + 6]]];
    const pos = slots[Math.min(enemies.length, 3) - 1];
    this.enemies = enemies.map((e, i) => mk(e.sheet, pos[i][0], pos[i][1], true, 'mist', e.hp, e.maxHp, true));
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  // ------------------------------------------------------------ animation API (all return when done)

  play(a: Actor, tag: string, loop = false) {
    a.tag = tag;
    a.tagStart = now();
    a.loop = loop;
  }

  /** Plays a tag once and returns to idle; resolves after `ms` or the tag length. */
  async anim(a: Actor, tag: string, ms?: number) {
    this.play(a, tag);
    const d = ms ?? (a.sheet ? tagDuration(a.sheet, tag) : 300);
    await sleep(d);
    if (!a.dead && a.tag === tag) this.play(a, 'idle', true);
  }

  moveTo(a: Actor, x: number, dur: number) {
    a.move = { fromX: a.x, toX: x, start: now(), dur };
    return sleep(dur);
  }

  center(a: Actor): [number, number] {
    return [a.x, a.y - a.height / 2];
  }

  hitFlash(a: Actor, heavy = false) {
    a.flashUntil = now() + 120;
    a.shakeUntil = now() + (heavy ? 260 : 160);
    if (heavy) this.shakeScreenUntil = now() + 180;
  }

  number(a: Actor, value: number | string, color: ColorName) {
    const [x, y] = this.center(a);
    this.floaters.push({ text: String(value), x: x + (Math.random() * 8 - 4), y: y - a.height / 2 - 6, born: now(), color });
  }

  sparks(x: number, y: number, color: ColorName, n = 8, speed = 0.05) {
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const v = speed * (0.5 + Math.random());
      this.particles.push({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - 0.02, life: 350 + Math.random() * 250, born: now(), color, size: 1, gravity: 0.0001 });
    }
  }

  slash(a: Actor, color: ColorName = 'bone') {
    const [x, y] = this.center(a);
    this.slashes.push({ x, y, born: now(), color, dir: a.flip ? 1 : -1 });
  }

  projectile(kind: 'arrow' | 'bolt', from: Actor, to: Actor, dur: number, color: ColorName = 'gold'): Promise<void> {
    const [fx, fy] = this.center(from);
    const [tx, ty] = this.center(to);
    return new Promise((resolve) => this.projectiles.push({ kind, from: [fx + (from.flip ? -12 : 12), fy - 4], to: [tx, ty], start: now(), dur, color, resolve }));
  }

  async die(a: Actor) {
    a.dead = true;
    this.play(a, 'death');
    a.showBar = false;
    const [x, y] = this.center(a);
    this.sparks(x, y + 6, 'ash', 10, 0.03);
    if (!a.sheet) a.alpha = 0.3;
    await sleep(a.sheet ? tagDuration(a.sheet, 'death') : 500);
  }

  async fadeOut(a: Actor, ms = 400) {
    const start = now();
    while (now() - start < ms) {
      a.alpha = 1 - (now() - start) / ms;
      await sleep(16);
    }
    a.alpha = 0;
  }

  dim(ms: number) {
    this.dimUntil = now() + ms;
  }

  // ------------------------------------------------------------ drawing

  private actorPos(a: Actor, t: number): [number, number] {
    if (a.move) {
      const k = Math.min(1, (t - a.move.start) / a.move.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      a.x = a.move.fromX + (a.move.toX - a.move.fromX) * e;
      if (k >= 1) a.move = undefined;
    }
    let x = a.x;
    if (t < a.shakeUntil) x += Math.round(Math.sin(t / 18) * 3);
    return [Math.round(x), Math.round(a.y)];
  }

  private drawActor(ctx: CanvasRenderingContext2D, a: Actor, t: number) {
    if (a.alpha <= 0) return;
    const [x, y] = this.actorPos(a, t);
    // shadow
    ctx.globalAlpha = 0.35 * a.alpha;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(x - 10, y - 1, 20, 2);
    ctx.fillRect(x - 7, y - 2, 14, 4);
    ctx.globalAlpha = a.alpha;
    if (a.sheet) {
      const frame = frameAt(a.sheet, a.tag, t - a.tagStart, a.loop);
      if (t < a.flashUntil) drawFlash(ctx, a.sheet, frame, x, y, a.flip);
      else drawFrame(ctx, a.sheet, frame, x, y, a.flip);
    } else {
      ctx.fillStyle = COLORS[t < a.flashUntil ? 'parchment' : a.color];
      ctx.fillRect(x - 6, y - 40, 12, 40);
    }
    ctx.globalAlpha = 1;
  }

  private drawBar(ctx: CanvasRenderingContext2D, a: Actor) {
    if (!a.showBar || a.alpha <= 0) return;
    const w = 24;
    const x = Math.round(a.x - w / 2);
    const y = Math.round(a.y - a.height - 6);
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(x - 1, y - 1, w + 2, 4);
    ctx.fillStyle = COLORS.blood;
    ctx.fillRect(x, y, w, 2);
    ctx.fillStyle = COLORS.ember;
    ctx.fillRect(x, y, Math.max(0, Math.round((w * a.hp) / a.maxHp)), 2);
  }

  private text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: ColorName) {
    const S = 2;
    const w = (s.length * 4 - 1) * S;
    let cx = Math.round(x - w / 2);
    const cy = Math.round(y);
    for (const ch of s) {
      const g = DIGITS[ch];
      if (g) {
        ctx.fillStyle = COLORS.ink;
        for (let r = 0; r < 5; r++) for (let col = 0; col < 3; col++) if (g[r][col] === '1') ctx.fillRect(cx + col * S - 1, cy + r * S - 1, S + 2, S + 2);
        ctx.fillStyle = COLORS[color];
        for (let r = 0; r < 5; r++) for (let col = 0; col < 3; col++) if (g[r][col] === '1') ctx.fillRect(cx + col * S, cy + r * S, S, S);
      }
      cx += 4 * S;
    }
  }

  draw() {
    const t = now();
    const ctx = this.view.ctx;
    ctx.save();
    if (t < this.shakeScreenUntil) ctx.translate(Math.round(Math.sin(t / 15) * 2), 0);
    ctx.drawImage(this.bg, 0, 0);
    const actors = [this.hero, ...this.enemies].sort((a, b) => a.y - b.y);
    for (const a of actors) this.drawActor(ctx, a, t);
    for (const e of this.enemies) this.drawBar(ctx, e);

    // slashes: short arcs
    this.slashes = this.slashes.filter((s) => t - s.born < 220);
    for (const s of this.slashes) {
      const k = (t - s.born) / 220;
      ctx.fillStyle = COLORS[s.color];
      for (let i = 0; i < 10; i++) {
        const a = -1.2 + (i / 9) * 2.4 * Math.min(1, k * 2);
        const r = 16;
        ctx.globalAlpha = 1 - k;
        ctx.fillRect(Math.round(s.x + Math.cos(a) * r * s.dir), Math.round(s.y + Math.sin(a) * r), 1, 1);
        ctx.fillRect(Math.round(s.x + Math.cos(a) * (r - 1) * s.dir), Math.round(s.y + Math.sin(a) * (r - 1)), 1, 1);
      }
      ctx.globalAlpha = 1;
    }

    // projectiles
    this.projectiles = this.projectiles.filter((p) => {
      const k = Math.min(1, (t - p.start) / p.dur);
      const x = p.from[0] + (p.to[0] - p.from[0]) * k;
      const y = p.from[1] + (p.to[1] - p.from[1]) * k - Math.sin(k * Math.PI) * (p.kind === 'arrow' ? 4 : 2);
      if (p.kind === 'arrow') {
        const dir = Math.sign(p.to[0] - p.from[0]);
        ctx.fillStyle = COLORS.straw;
        ctx.fillRect(Math.round(x - 5 * dir * (dir > 0 ? 1 : 0)), Math.round(y), 6, 1);
        ctx.fillStyle = COLORS.mist;
        ctx.fillRect(Math.round(x + (dir > 0 ? 1 : -5)), Math.round(y), 1, 1);
      } else {
        ctx.fillStyle = COLORS[p.color];
        ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
        ctx.fillStyle = COLORS.parchment;
        ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
        if (Math.random() < 0.6) this.particles.push({ x, y, vx: -0.01 * Math.sign(p.to[0] - p.from[0]), vy: (Math.random() - 0.5) * 0.02, life: 200, born: t, color: p.color, size: 1 });
      }
      if (k >= 1) {
        p.resolve();
        return false;
      }
      return true;
    });

    // particles
    this.particles = this.particles.filter((p) => t - p.born < p.life);
    for (const p of this.particles) {
      const dt = t - p.born;
      const x = p.x + p.vx * dt;
      const y = p.y + p.vy * dt + (p.gravity ?? 0) * dt * dt;
      ctx.globalAlpha = 1 - dt / p.life;
      ctx.fillStyle = COLORS[p.color];
      ctx.fillRect(Math.round(x), Math.round(y), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    if (this.cue) this.drawCue(ctx, t);

    // floating numbers
    this.floaters = this.floaters.filter((f) => t - f.born < 900);
    for (const f of this.floaters) {
      const dt = t - f.born;
      this.text(ctx, f.text, f.x, f.y - Math.min(8, dt / 40), f.color);
    }
    if (t < this.dimUntil) {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(0, 0, BATTLE_W, BATTLE_H);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    this.view.present();
  }

  private ring(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: ColorName) {
    ctx.fillStyle = COLORS[color];
    const steps = Math.max(12, Math.round(r * 6));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
    }
  }

  private drawCue(ctx: CanvasRenderingContext2D, t: number) {
    const cue = this.cue!;
    const { plan } = cue;
    const el = t - cue.start;
    const [hx, hy] = this.center(this.hero);
    const cx = hx;
    const cy = hy - 4;
    const T = plan.impacts[0];
    const kind = plan.spec.kind;
    const resultColor = (q: Quality | undefined): ColorName => (q === 'perfect' ? 'gold' : q === 'good' ? 'lichen' : q === 'miss' ? 'ember' : 'bone');

    if (kind === 'tap' || kind === 'swipe') {
      const k = Math.max(0, 1 - el / T);
      const r = 8 + 30 * k;
      if (cue.shown[0] === undefined) {
        this.ring(ctx, cx, cy, 8, 'gold');
        if (el < T + plan.good) this.ring(ctx, cx, cy, r, 'bone');
      } else this.ring(ctx, cx, cy, 8 + Math.min(8, (el - T) / 25), resultColor(cue.shown[0]));
      if (kind === 'swipe' && plan.dir) this.arrow(ctx, cx, cy - 46, plan.dir, cue.shown[0] ? resultColor(cue.shown[0]) : 'gold');
      if (kind === 'tap') {
        ctx.fillStyle = COLORS[cue.shown[0] ? resultColor(cue.shown[0]) : 'parchment'];
        ctx.fillRect(cx - 1, cy - 1, 2, 2);
      }
    } else if (kind === 'hold') {
      // vertical meter next to the hero: fills up until the impact; release at the top line
      const x = hx + 22;
      const top = hy - 34;
      const h = 48;
      const k = Math.min(1.15, el / T);
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(x - 1, top - 5, 6, h + 7);
      ctx.fillStyle = COLORS.slate;
      ctx.fillRect(x, top - 4, 4, h + 5);
      const fill = Math.round(h * k);
      ctx.fillStyle = COLORS[cue.shown[0] ? resultColor(cue.shown[0]) : cue.pressed ? 'sky' : 'stone'];
      ctx.fillRect(x, top + h - fill, 4, Math.max(0, fill));
      // target band (good window) and line (impact)
      const band = Math.max(1, Math.round((plan.good / T) * h));
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(x - 1, top - band, 6, band * 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(x - 2, top, 8, 1);
    } else {
      // sequence: beats slide along a lane toward the hero
      const laneY = 14;
      const target = hx;
      const speed = 0.12;
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(0, laneY - 7, BATTLE_W, 15);
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(target - 6, laneY - 7, 1, 15);
      ctx.fillRect(target + 6, laneY - 7, 1, 15);
      plan.impacts.forEach((imp, i) => {
        const shown = cue.shown[i];
        const x = target + (imp - el) * speed;
        if (shown) {
          if (el - imp < 300) {
            ctx.fillStyle = COLORS[resultColor(shown)];
            ctx.fillRect(target - 4, laneY - 4, 9, 9);
          }
          return;
        }
        if (x > BATTLE_W + 6 || x < target - 16) return;
        ctx.fillStyle = COLORS.ink;
        ctx.fillRect(Math.round(x) - 5, laneY - 5, 11, 11);
        ctx.fillStyle = COLORS.parchment;
        ctx.fillRect(Math.round(x) - 4, laneY - 4, 9, 9);
        ctx.fillStyle = COLORS.ember;
        ctx.fillRect(Math.round(x) - 2, laneY - 2, 5, 5);
      });
    }
  }

  private arrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, dir: string, color: ColorName) {
    // 9×9 arrow pointing right, rotated by direction
    const shape = ['....#....', '.....#...', '......#..', '.......#.', '#########', '.......#.', '......#..', '.....#...', '....#....'];
    const rot = (x: number, y: number): [number, number] => {
      if (dir === 'right') return [x, y];
      if (dir === 'left') return [-x, y];
      if (dir === 'down') return [y, x];
      return [y, -x];
    };
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 9; x++) {
        if (shape[y][x] !== '#') continue;
        const [rx, ry] = rot(x - 4, y - 4);
        ctx.fillStyle = COLORS.ink;
        ctx.fillRect(cx + rx * 2, cy + ry * 2, 3, 3);
        ctx.fillStyle = COLORS[color];
        ctx.fillRect(cx + rx * 2, cy + ry * 2, 2, 2);
      }
  }
}

export { sleep };
