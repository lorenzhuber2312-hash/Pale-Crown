// Battle canvas: side view, hero left, enemies right. Draws sprites, VFX, damage numbers and defense cues.
// Knows nothing about rules: the battle screen tells it what to animate.
import { createPixelView, type PixelView } from './pixelCanvas.ts';
import { drawSceneBase, drawSceneFx, drawWeather, type SceneOpts } from './scenes.ts';
import { COLORS, type ColorName } from './palette.ts';
import { drawFrame, frameAt, tagDuration, type Sheet } from './sprites.ts';
import { drawVfx, VFX } from './vfx.ts';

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

export const BATTLE_W = 270;
export const BATTLE_H = 180;
const GROUND = 166;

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

interface Effect {
  name: string;
  x: number;
  y: number;
  flip: boolean;
  born: number;
  from: number;
  to: number;
  ms: number;
  resolve: () => void;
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

const now = () => performance.now();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class BattleView {
  readonly view: PixelView;
  hero!: Actor;
  enemies: Actor[] = [];
  cue: Cue | null = null;
  private bg: HTMLCanvasElement;
  private particles: Particle[] = [];
  private effects: Effect[] = [];
  /** canvas plus an HTML layer for numbers, sized to the canvas */
  readonly frame: HTMLDivElement;
  private overlay: HTMLDivElement;
  private projectiles: Projectile[] = [];
  private slashes: Slash[] = [];
  private raf = 0;
  private shakeScreenUntil = 0;
  private dimUntil = 0;
  running = false;

  private scene: SceneOpts;

  constructor(scene: SceneOpts) {
    this.view = createPixelView(BATTLE_W, BATTLE_H, 'battle-view');
    this.scene = scene;
    this.frame = document.createElement('div');
    this.frame.className = 'battle-frame';
    this.overlay = document.createElement('div');
    this.overlay.className = 'battle-float';
    this.frame.append(this.view.canvas, this.overlay);
    // backdrop: the ground part of the scene art at 1:1, graded once; fx and weather are drawn per frame
    this.bg = document.createElement('canvas');
    this.bg.width = BATTLE_W;
    this.bg.height = BATTLE_H;
    drawSceneBase(this.bg.getContext('2d')!, scene, BATTLE_W, BATTLE_H, 'battle');
  }

  setActors(hero: { sheet: Sheet | null; hp: number; maxHp: number }, enemies: { sheet: Sheet | null; hp: number; maxHp: number }[]) {
    const mk = (sheet: Sheet | null, x: number, y: number, flip: boolean, color: ColorName, hp: number, maxHp: number, showBar: boolean): Actor => ({
      sheet, color, baseX: x, baseY: y, x, y, flip, tag: 'idle', tagStart: now() - Math.random() * 800, loop: true,
      flashUntil: 0, shakeUntil: 0, dead: false, alpha: 1, hp, maxHp, showBar, height: sheet ? spriteHeight(sheet) : 40,
    });
    this.hero = mk(hero.sheet, 68, GROUND, false, 'peach', hero.hp, hero.maxHp, false);
    const slots: [number, number][][] = [[[200, GROUND]], [[184, GROUND - 8], [234, GROUND + 4]], [[172, GROUND - 10], [236, GROUND - 6], [206, GROUND + 6]]];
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

  /** Floating number in the UI pixel font above an actor. */
  number(a: Actor, value: number | string, color: ColorName) {
    const [x, y] = this.center(a);
    const el = document.createElement('span');
    el.className = 'float-num';
    el.textContent = String(value);
    el.style.left = `${((x + (Math.random() * 8 - 4)) / BATTLE_W) * 100}%`;
    el.style.top = `${((y - a.height / 2 - 4) / BATTLE_H) * 100}%`;
    el.style.color = COLORS[color];
    this.overlay.append(el);
    window.setTimeout(() => el.remove(), 950);
  }

  /** Plays an LPC-style effect centred at (x, y); resolves when it ends. */
  effect(name: string, x: number, y: number, opts: { flip?: boolean; from?: number; to?: number; speed?: number } = {}): Promise<void> {
    const info = VFX[name];
    if (!info) return Promise.resolve();
    return new Promise((resolve) => this.effects.push({
      name, x, y, flip: !!opts.flip, born: now(), from: opts.from ?? 0, to: opts.to ?? info.frames - 1, ms: info.ms / (opts.speed ?? 1), resolve,
    }));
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

  draw() {
    const t = now();
    const ctx = this.view.ctx;
    ctx.save();
    if (t < this.shakeScreenUntil) ctx.translate(Math.round(Math.sin(t / 15) * 2), 0);
    ctx.drawImage(this.bg, 0, 0);
    drawSceneFx(ctx, this.scene, t, BATTLE_W, BATTLE_H, 'battle');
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

    // sprite effects
    this.effects = this.effects.filter((e) => {
      const f = e.from + Math.floor((t - e.born) / e.ms);
      if (f > e.to) {
        e.resolve();
        return false;
      }
      drawVfx(ctx, e.name, f, e.x, e.y, e.flip);
      return true;
    });
    drawWeather(ctx, this.scene, t, BATTLE_W, BATTLE_H);

    if (this.cue) this.drawCue(ctx, t);

    if (t < this.dimUntil) {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(0, 0, BATTLE_W, BATTLE_H);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    this.view.present();
  }

  /** 1-px circle with a dark outline inside and out (midpoint algorithm, no gaps). */
  private ring(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: ColorName, outline = true) {
    const plot = (rad: number, c: ColorName) => {
      ctx.fillStyle = COLORS[c];
      let x = Math.round(rad), y = 0, err = 1 - x;
      cx = Math.round(cx);
      cy = Math.round(cy);
      while (x >= y) {
        for (const [dx, dy] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) ctx.fillRect(cx + dx, cy + dy, 1, 1);
        y++;
        if (err < 0) err += 2 * y + 1;
        else {
          x--;
          err += 2 * (y - x) + 1;
        }
      }
    };
    if (outline) {
      plot(r + 1, 'ink');
      if (r > 2) plot(r - 1, 'ink');
    }
    plot(r, color);
  }

  /** Small diamond marker with outline. */
  private gem(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: ColorName) {
    x = Math.round(x);
    y = Math.round(y);
    for (let dy = -r - 1; dy <= r + 1; dy++) {
      const w = r + 1 - Math.abs(dy);
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(x - w, y + dy, w * 2 + 1, 1);
    }
    for (let dy = -r; dy <= r; dy++) {
      const w = r - Math.abs(dy);
      ctx.fillStyle = COLORS[dy < 0 ? 'parchment' : color];
      ctx.fillRect(x - w, y + dy, w * 2 + 1, 1);
    }
    ctx.fillStyle = COLORS[color];
    ctx.fillRect(x - Math.max(0, r - 1), y, Math.max(1, r * 2 - 1), 1);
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
      const done = cue.shown[0];
      if (done === undefined) {
        // target ring with four gems, closing ring from outside
        this.ring(ctx, cx, cy, 10, 'gold');
        for (const [dx, dy] of [[0, -10], [10, 0], [0, 10], [-10, 0]]) this.gem(ctx, cx + dx, cy + dy, 1, 'gold');
        if (el < T + plan.good) this.ring(ctx, cx, cy, 10 + 34 * k, Math.abs(el - T) <= plan.good ? 'parchment' : 'bone');
      } else {
        const g = Math.min(1, (el - T) / 220);
        if (g < 1) this.ring(ctx, cx, cy, 10 + g * 10, resultColor(done));
      }
      if (kind === 'swipe' && plan.dir) {
        const bob = Math.round(Math.sin(el / 90) * 1.5);
        const [bx, by] = plan.dir === 'left' ? [-bob, 0] : plan.dir === 'right' ? [bob, 0] : plan.dir === 'up' ? [0, -bob] : [0, bob];
        this.arrow(ctx, cx + bx, cy - 40 + by, plan.dir, done ? resultColor(done) : 'gold');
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
          if (el - imp < 300) this.gem(ctx, target, laneY, 5, resultColor(shown));
          return;
        }
        if (x > BATTLE_W + 6 || x < target - 16) return;
        this.gem(ctx, x, laneY, 5, 'ember');
      });
    }
  }

  private arrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, dir: string, color: ColorName) {
    // 15×11 arrow pointing right at 1 px, rotated by direction; outline first, then fill
    const cells: [number, number][] = [];
    for (let x = 0; x <= 14; x++)
      for (let y = -5; y <= 5; y++) if ((x <= 8 && Math.abs(y) <= 1) || (x >= 7 && Math.abs(y) <= 13 - x)) cells.push([x - 7, y]);
    const rot = ([x, y]: [number, number]): [number, number] =>
      dir === 'right' ? [x, y] : dir === 'left' ? [-x, y] : dir === 'down' ? [y, x] : [y, -x];
    cx = Math.round(cx);
    cy = Math.round(cy);
    ctx.fillStyle = COLORS.ink;
    for (const c of cells) {
      const [x, y] = rot(c);
      ctx.fillRect(cx + x - 1, cy + y - 1, 3, 3);
    }
    for (const c of cells) {
      const [x, y] = rot(c);
      ctx.fillStyle = COLORS[c[1] < 0 ? 'parchment' : color];
      ctx.fillRect(cx + x, cy + y, 1, 1);
    }
  }

}

export { sleep };
