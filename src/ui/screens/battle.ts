// Battle screen: canvas side view on top, actions in the lower third. During enemy turns the whole screen is the
// defense pad (tap / swipe / hold / sequence). Rules live in engine/combat; this file only sequences animations.
import { button, h } from '../dom.ts';
import type { App } from '../app.ts';
import type { Content, EnemyDef, RunState } from '../../engine/types.ts';
import { TIMES } from '../../engine/types.ts';
import {
  applyBattleResult, attackAnim, endRound, enemyPhase, fleeChance, heroAttack, heroFlee, heroItem, heroSkill, resolveEnemyAttack,
  startBattle, usableItems, usableSkills, type BattleEvent, type BattleState, type EnemyTurnPlan,
} from '../../engine/combat/battle.ts';
import { judgeDefense, type DefenseInput, type Direction, type Quality } from '../../engine/combat/defense.ts';
import { maxMana } from '../../engine/stats.ts';
import { BattleView, sleep, type Actor } from '../../render/battleView.ts';
import { enemySheet, heroSheet } from '../../render/sprites.ts';
import { COLORS, RARITY_COLOR } from '../../render/palette.ts';
import { playMusic, sfx, unlockAudio } from '../../audio/audio.ts';
import { formatChange } from '../format.ts';
import { bar } from './common.ts';

export interface BattleOptions {
  enemies: string[];
  canFlee?: boolean;
  /** an early, clearly stronger enemy: warn at the start */
  strong?: boolean;
  training?: boolean;
  /** called when the battle screen is done (after the result panel) */
  onDone: (result: 'win' | 'flee' | 'death', cause: string) => void;
  /** resume a saved battle */
  state?: BattleState;
  /** called at the start of every player turn with the current state (autosave) */
  onTurn?: (b: BattleState) => void;
}

const KIND_HINT: Record<string, [string, string]> = {
  tap: ['Tippen!', 'Tippe, wenn sich der Ring um dich schließt.'],
  swipe: ['Wischen!', 'Wische in Pfeilrichtung, wenn sich der Ring schließt.'],
  hold: ['Halten …', 'Finger auflegen und halten – loslassen, wenn der Balken die goldene Linie erreicht.'],
  sequence: ['Im Takt!', 'Tippe jedes Mal, wenn ein Zeichen die goldene Markierung erreicht.'],
};
const QUALITY_TEXT: Record<Quality, string> = { perfect: 'Perfekt!', good: 'Abgewehrt', miss: 'Getroffen' };

function enemyAnim(anim: string | undefined): string {
  return anim === 'cast' ? 'cast' : anim === 'shoot' ? 'shoot' : anim === 'thrust' ? 'thrust' : 'attack';
}

function skillAnim(anim: string | undefined): string {
  if (anim === 'slash' || anim === 'attack') return 'attack';
  if (anim === 'shoot') return 'shoot';
  if (anim === 'thrust') return 'thrust';
  return 'cast';
}

const ELEMENT_COLOR: Record<string, keyof typeof COLORS> = { fire: 'orange', ice: 'ice', holy: 'gold', poison: 'lichen', shadow: 'violet', lightning: 'sky' };
/** LPC-style spell effect per element (assets/vfx). */
const ELEMENT_VFX: Record<string, string> = { fire: 'fire', ice: 'frost', lightning: 'lightning', holy: 'rays', poison: 'water', water: 'water', wind: 'wind', shadow: 'smoke', storm: 'storm' };

export function battleScreen(app: App, run: RunState, opts: BattleOptions): HTMLElement {
  const c = app.c;
  const settings = app.meta.settings;
  const b = opts.state ?? startBattle(c, run, opts.enemies, { canFlee: opts.canFlee, training: opts.training });
  const defs = b.enemies.map((e) => c.enemies[e.id]);
  const isBoss = defs.some((d) => d.boss);
  playMusic(isBoss ? 'boss' : 'battle');

  const region = c.regions[run.region];
  const view = new BattleView({ scene: region?.scene ?? 'road', time: TIMES[run.time], weather: run.weather, seed: 'battle' + run.day });
  const root = h('div', { class: 'screen battle-screen' });
  const stage = h('div', { class: 'battle-stage' }, view.frame);
  const title = h('div', { class: 'battle-title' }, defs.map((d) => d.name).join(' · '), opts.training ? h('span', { class: 'small' }, ' (Übung)') : null);
  const heroBars = h('div', { class: 'battle-hero' });
  const log = h('div', { class: 'battle-log', role: 'status', 'aria-live': 'polite' });
  const feedback = h('div', { class: 'defense-feedback' });
  const actions = h('div', { class: 'battle-actions' });
  stage.append(feedback);
  root.append(title, stage, heroBars, log, actions);

  const fit = () => view.view.fit(Math.min(window.innerWidth, 560), Math.max(220, window.innerHeight * 0.48));
  window.addEventListener('resize', fit);
  let alive = true;
  app.onLeave(() => {
    alive = false;
    view.stop();
    window.removeEventListener('resize', fit);
    detachInput();
  });

  const updateBars = () => {
    heroBars.replaceChildren(
      h('div', { class: 'battle-hero-name' }, run.hero.name, b.guardCharges ? h('span', { class: 'guard', title: 'Legendärer Schutz' }, ` ${'◆'.repeat(b.guardCharges)}`) : null,
        statusChips(b.hero.status)),
      bar(b.hero.hp, b.hero.maxHp, 'bar-hp', 'Lebenspunkte'),
      bar(run.hero.mana, maxMana(c, run.hero), 'bar-mana', 'Mana'),
    );
    view.enemies.forEach((a, i) => (a.hp = b.enemies[i].hp));
  };
  const say = (text: string) => {
    log.textContent = text;
  };
  const showFeedback = (text: string, cls: string) => {
    feedback.textContent = text;
    feedback.className = `defense-feedback show ${cls}`;
    window.setTimeout(() => (feedback.className = 'defense-feedback'), 650);
  };

  // ------------------------------------------------------------ input capture during enemy turns
  let inputs: DefenseInput[] = [];
  let cueStart = 0;
  let down: { x: number; y: number; swiped: boolean } | null = null;
  const t = (ev: Event) => ev.timeStamp - cueStart - settings.inputOffset;
  const onDown = (ev: PointerEvent) => {
    ev.preventDefault();
    down = { x: ev.clientX, y: ev.clientY, swiped: false };
    inputs.push({ type: 'tap', t: t(ev) }, { type: 'press', t: t(ev) });
    if (view.cue) view.cue.pressed = true;
  };
  const onMove = (ev: PointerEvent) => {
    if (!down || down.swiped) return;
    const dx = ev.clientX - down.x;
    const dy = ev.clientY - down.y;
    if (Math.hypot(dx, dy) < 28) return;
    down.swiped = true;
    const dir: Direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    inputs.push({ type: 'swipe', t: t(ev), dir });
  };
  const onUp = (ev: PointerEvent) => {
    down = null;
    inputs.push({ type: 'release', t: t(ev) });
    if (view.cue) view.cue.pressed = false;
  };
  const keyDir: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.repeat) return;
    if (ev.type === 'keydown' && keyDir[ev.key]) inputs.push({ type: 'swipe', t: t(ev), dir: keyDir[ev.key] });
    else if (ev.key === ' ' || ev.key === 'Enter') {
      ev.preventDefault();
      if (ev.type === 'keydown') inputs.push({ type: 'tap', t: t(ev) }, { type: 'press', t: t(ev) });
      else inputs.push({ type: 'release', t: t(ev) });
    }
  };
  function attachInput() {
    root.classList.add('defending');
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
  }
  function detachInput() {
    root.classList.remove('defending');
    root.removeEventListener('pointerdown', onDown);
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerup', onUp);
    root.removeEventListener('pointercancel', onUp);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKey);
  }

  // ------------------------------------------------------------ animations for battle events
  const enemyActor = (i: number) => view.enemies[i];

  async function heroStrike(anim: string, target: number, events: BattleEvent[]) {
    const hero = view.hero;
    const foe = enemyActor(target);
    if (anim === 'attack' || anim === 'thrust') {
      await view.moveTo(hero, foe.x - 40, 220);
      view.play(hero, anim);
      sfx('slash');
      await sleep(240);
      view.slash(foe);
      showHits(events);
      await sleep(260);
      view.play(hero, 'idle', true);
      await view.moveTo(hero, hero.baseX, 240);
    } else if (anim === 'shoot') {
      view.play(hero, 'shoot');
      await sleep(420);
      sfx('bow');
      await view.projectile('arrow', hero, foe, 260);
      showHits(events);
      await sleep(200);
      view.play(hero, 'idle', true);
    } else {
      view.play(hero, 'cast');
      sfx('spell');
      await sleep(300);
      const ev = events.find((e) => e.type === 'heroSkill' || e.type === 'heroAttack') as { skill?: string } | undefined;
      const element = (ev?.skill && c.skills[ev.skill]?.element) || '';
      const fx = ELEMENT_VFX[element];
      if (fx) {
        const [fxX, fxY] = view.center(foe);
        void view.effect(fx, fx === 'fire' ? fxX - 34 : fxX, fx === 'fire' ? fxY - 4 : fxY - 10);
        await sleep(420);
      } else await view.projectile('bolt', hero, foe, 320, ELEMENT_COLOR[element] ?? 'orange');
      showHits(events);
      await sleep(200);
      view.play(hero, 'idle', true);
    }
  }

  function showHits(events: BattleEvent[]) {
    for (const e of events) {
      if (e.type === 'heroAttack') {
        const a = enemyActor(e.target);
        if (e.miss) {
          view.number(a, '-', 'mist');
          sfx('miss');
          say('Daneben.');
        } else {
          view.hitFlash(a, e.crit);
          view.number(a, e.damage, e.crit ? 'gold' : 'parchment');
          const [x, y] = view.center(a);
          void view.effect('hit', x - 4, y - 4);
          if (e.crit) void view.effect('sparkle', x + 6, y - 10);
          view.sparks(x, y, e.crit ? 'gold' : 'bone', e.crit ? 14 : 8);
          sfx('hit');
          say(`${e.crit ? 'Kritischer Treffer! ' : ''}${e.damage} Schaden${e.weak ? ' – Schwachstelle!' : e.resist ? ' – kaum Wirkung.' : '.'}`);
        }
      }
      if (e.type === 'heroSkill' && e.target >= 0 && e.damage !== undefined) {
        const a = enemyActor(e.target);
        view.hitFlash(a, true);
        view.number(a, e.damage, e.weak ? 'gold' : 'parchment');
        const [x, y] = view.center(a);
        view.sparks(x, y, ELEMENT_COLOR[c.skills[e.skill]?.element ?? ''] ?? 'bone', 12);
        sfx('hit');
        say(`${c.skills[e.skill]?.name}: ${e.damage} Schaden${e.weak ? ' – Schwachstelle!' : e.resist ? ' – kaum Wirkung.' : '.'}${e.status ? ` ${statusName(e.status)}.` : ''}`);
      }
    }
    updateBars();
  }

  async function playDefeats(events: BattleEvent[]) {
    for (const e of events) if (e.type === 'enemyDefeated') {
      sfx('enemyDown');
      const [sx, sy] = view.center(enemyActor(e.target));
      void view.effect('smoke', sx, sy + 4, { speed: 0.8 });
      await view.die(enemyActor(e.target));
      await view.fadeOut(enemyActor(e.target), 400);
    }
  }

  async function playHeroEvents(events: BattleEvent[]) {
    const first = events[0];
    if (!first) return;
    if (first.type === 'heroAttack') await heroStrike(attackAnim(c, run), first.target, events);
    else if (first.type === 'heroSkill') {
      const sk = c.skills[first.skill];
      const anim = skillAnim(first.anim);
      if (first.target < 0) {
        view.play(view.hero, 'cast');
        sfx(first.heal ? 'heal' : 'spell');
        const [x, y] = view.center(view.hero);
        view.sparks(x, y, first.heal ? 'lichen' : 'gold', 16, 0.04);
        void view.effect(first.heal || sk?.element === 'holy' ? 'rays' : 'sparkle', x, y - 6);
        if (first.heal) view.number(view.hero, `+${first.heal}`, 'lichen');
        say(`${sk?.name}${first.heal ? `: +${first.heal} LP.` : first.status ? `: ${statusName(first.status)}.` : '.'}`);
        await sleep(650);
        view.play(view.hero, 'idle', true);
      } else await heroStrike(anim, first.target, events);
    } else if (first.type === 'heroItem') {
      const it = c.items[first.item];
      sfx('heal');
      if (first.heal) view.number(view.hero, `+${first.heal}`, 'lichen');
      if (first.mana) view.number(view.hero, `+${first.mana}`, 'sky');
      say(`${it?.name}${first.heal ? `: +${first.heal} LP` : ''}${first.mana ? `: +${first.mana} Mana` : ''}.`);
      await sleep(600);
    } else if (first.type === 'flee') {
      if (first.success) {
        sfx('flee');
        say('Du entkommst.');
        await view.moveTo(view.hero, -40, 500);
      } else {
        sfx('miss');
        say(`Die Flucht misslingt (${first.chance} %).`);
        await sleep(500);
      }
    }
    updateBars();
    await playDefeats(events);
  }

  // ------------------------------------------------------------ enemy turn with a defense minigame
  async function defend(plan: EnemyTurnPlan): Promise<void> {
    const def = c.enemies[b.enemies[plan.enemy].id];
    const foe = enemyActor(plan.enemy);
    const kind = plan.defense.spec.kind;
    const [hint, help] = KIND_HINT[kind];
    say(`${def.name}: ${plan.attack.name}`);
    actions.replaceChildren(h('div', { class: 'defense-hint' }, h('strong', null, hint), h('span', null, help)));
    await sleep(650);
    if (!alive) return;

    inputs = [];
    cueStart = performance.now();
    view.cue = { plan: plan.defense, start: cueStart, shown: plan.defense.impacts.map(() => undefined), pressed: false };
    attachInput();
    sfx('cue');
    {
      // tell: a glint on the attacker, like a blade catching the light
      const [gx, gy] = view.center(foe);
      void view.effect('sparkle', gx - 10, gy - 8, { speed: 0.8 });
    }

    const anim = enemyAnim(plan.attack.anim);
    const melee = anim === 'attack';
    const impacts = plan.defense.impacts;
    const strikeLead = foe.sheet ? Math.min(380, sheetLead(foe)) : 200;
    // enemy choreography runs alongside the judging loop
    void (async () => {
      const startMove = Math.max(0, impacts[0] - strikeLead - 260);
      await sleep(startMove);
      if (melee) await view.moveTo(foe, view.hero.x + 40, 260);
      for (let i = 0; i < impacts.length; i++) {
        const wait = impacts[i] - strikeLead - (performance.now() - cueStart);
        if (wait > 0) await sleep(wait);
        view.play(foe, anim);
        if (!melee && i === 0) {
          sfx('spell');
          void view.projectile('bolt', foe, view.hero, Math.max(120, strikeLead), ELEMENT_COLOR[plan.attack.element ?? ''] ?? 'violet');
        }
      }
    })();

    // judge each beat at its impact (or when its window closes)
    const shown = view.cue.shown;
    while (alive) {
      const el = performance.now() - cueStart;
      const q = judgeDefense(plan.defense, inputs);
      impacts.forEach((imp, i) => {
        if (shown[i] || el < imp) return;
        if (q[i] !== 'miss' || el > imp + plan.defense.good) {
          shown[i] = q[i];
          beatFeedback(q[i], kind, plan.attack.element ?? '');
        }
      });
      if (el > plan.defense.duration && shown.every(Boolean)) break;
      await sleep(16);
    }
    detachInput();
    const qualities = judgeDefense(plan.defense, inputs);
    const events = resolveEnemyAttack(c, run, b, plan, qualities);
    await sleep(150);
    view.cue = null;
    for (const e of events) {
      if (e.type === 'enemyHit') {
        if (e.damage > 0) {
          view.number(view.hero, e.damage, 'ember');
          say(`${plan.attack.name}: ${e.damage} Schaden${e.guarded ? ' (legendärer Schutz)' : ''}.`);
          if (e.guarded) {
            const [gx, gy] = view.center(view.hero);
            void view.effect('guard_shell', gx, gy, { from: 4, speed: 1.4 });
          }
        } else say(`${plan.attack.name} abgewehrt.`);
      }
      if (e.type === 'counter') {
        view.play(view.hero, 'attack');
        sfx('slash');
        await sleep(200);
        view.hitFlash(foe, true);
        view.number(foe, e.damage, 'gold');
        say(`Gegenschlag: ${e.damage} Schaden!`);
        await sleep(250);
        view.play(view.hero, 'idle', true);
      }
      if (e.type === 'manaGain') {
        view.number(view.hero, `+${e.amount}`, 'sky');
        say('Perfekt abgewehrt: +1 Mana.');
      }
    }
    updateBars();
    if (melee) {
      view.play(foe, 'idle', true);
      await view.moveTo(foe, foe.baseX, 260);
    } else view.play(foe, 'idle', true);
    await playDefeats(events);
  }

  function sheetLead(a: Actor) {
    // strike frame of the attack tag lands about 60 % into it
    const tg = a.sheet!.tags.attack ?? a.sheet!.tags.idle;
    let total = 0;
    for (let i = tg.from; i <= tg.to; i++) total += a.sheet!.durations[i];
    return total * 0.6;
  }

  function beatFeedback(q: Quality, kind: string, element = '') {
    const hero = view.hero;
    const [x, y] = view.center(hero);
    if (q === 'perfect') {
      view.play(hero, kind === 'swipe' ? 'dodge' : 'block');
      if (kind === 'swipe') void view.moveTo(hero, hero.baseX - 10, 120).then(() => view.moveTo(hero, hero.baseX, 160));
      if (kind !== 'swipe') void view.effect('ice_shield', x, y, { from: 5, speed: 1.6 });
      void view.effect('sparkle', x + 12, y - 6);
      view.sparks(x + 10, y - 4, 'gold', 14, 0.07);
      sfx('perfect');
      if (settings.vibration) navigator.vibrate?.(25);
      showFeedback(QUALITY_TEXT.perfect, 'perfect');
    } else if (q === 'good') {
      view.play(hero, kind === 'swipe' ? 'dodge' : 'block');
      if (kind !== 'swipe') void view.effect('sparkle', x + 12, y - 6, { from: 0, to: 3 });
      view.sparks(x + 10, y - 4, 'bone', 8, 0.05);
      sfx('block');
      showFeedback(QUALITY_TEXT.good, 'good');
    } else {
      view.hitFlash(hero, true);
      void view.effect(ELEMENT_VFX[element] && element !== 'shadow' ? ELEMENT_VFX[element] : 'hit', x, y - 4, { speed: 1.5 });
      view.sparks(x, y, 'red', 10, 0.05);
      sfx('hurt');
      if (settings.vibration) navigator.vibrate?.([40, 30, 40]);
      showFeedback(QUALITY_TEXT.miss, 'miss');
    }
    window.setTimeout(() => !hero.dead && view.play(hero, 'idle', true), 300);
  }

  // ------------------------------------------------------------ turn flow
  async function enemyTurn() {
    const { events, plans } = enemyPhase(c, run, b, settings.defenseDifficulty);
    for (const e of events) {
      if (e.type === 'poison' && typeof e.target === 'number') {
        view.number(enemyActor(e.target), e.damage, 'lichen');
        say(`Gift: ${e.damage} Schaden.`);
        await sleep(400);
      }
      if (e.type === 'stunned') {
        say(`${c.enemies[b.enemies[e.enemy].id].name} ist betäubt.`);
        await sleep(500);
      }
    }
    updateBars();
    await playDefeats(events);
    for (const plan of plans) {
      if (!alive || b.phase !== 'enemy') break;
      await defend(plan);
      if ((b.phase as BattleState['phase']) === 'lost') break;
    }
    if (b.phase === 'enemy') {
      for (const e of endRound(c, run, b)) {
        if (e.type === 'poison' && e.target === 'hero') {
          view.number(view.hero, e.damage, 'lichen');
          say(`Gift: ${e.damage} Schaden.`);
          await sleep(400);
        }
      }
      updateBars();
    }
  }

  async function after(events: BattleEvent[]) {
    actions.replaceChildren();
    await playHeroEvents(events);
    if (!alive) return;
    if (b.phase === 'enemy') await enemyTurn();
    if (!alive) return;
    if (b.phase === 'won') return victory();
    if (b.phase === 'lost') return defeat();
    if (b.phase === 'fled') return fled();
    playerTurn();
  }

  function act(fn: () => BattleEvent[]) {
    unlockAudio();
    sfx('menu');
    void after(fn());
  }

  function living() {
    return b.enemies.map((e, i) => (e.hp > 0 ? i : -1)).filter((i) => i >= 0);
  }

  function withTarget(then: (target: number) => void) {
    const alive = living();
    if (alive.length === 1) return then(alive[0]);
    actions.replaceChildren(
      h('div', { class: 'battle-sub-title' }, 'Ziel wählen'),
      ...alive.map((i) => button(`${defs[i].name} · ${b.enemies[i].hp}/${b.enemies[i].maxHp} LP`, () => then(i), 'btn option')),
      button('Zurück', playerTurn, 'btn btn-small'),
    );
  }

  function playerTurn() {
    if (!alive) return;
    b.phase = 'player';
    opts.onTurn?.(b);
    if (b.round === 1 && !log.textContent) {
      const names = defs.map((d) => d.name).join(', ');
      const many = defs.length > 1;
      say(opts.strong ? `Vorsicht: ${names} ${many ? 'sind' : 'ist'} dir weit überlegen. Flucht ist keine Schande.` : `${names} ${many ? 'stellen' : 'stellt'} sich dir entgegen.`);
    }
    updateBars();
    const flee = b.canFlee ? fleeChance(c, run, b) : 0;
    actions.replaceChildren(
      h('div', { class: 'battle-grid' },
        button('Angriff', () => withTarget((tg) => act(() => heroAttack(c, run, b, tg))), 'btn btn-primary battle-btn'),
        button('Fähigkeit', skillMenu, 'btn battle-btn', { disabled: usableSkills(c, run).length === 0 }),
        button('Gegenstand', itemMenu, 'btn battle-btn', { disabled: usableItems(c, run).length === 0 }),
        button(b.canFlee ? ['Flucht', h('span', { class: 'opt-badge chance' }, `${flee} %`)] : 'Keine Flucht', () => act(() => heroFlee(c, run, b)), 'btn battle-btn', { disabled: !b.canFlee }),
      ),
    );
  }

  function skillMenu() {
    sfx('menu');
    const list = usableSkills(c, run);
    actions.replaceChildren(
      h('div', { class: 'battle-list' },
        ...list.map((sk) => button([
          h('span', { class: 'opt-text' }, sk.name, h('small', null, sk.description)),
          h('span', { class: 'opt-badge mana' }, `${sk.mana} MP`),
        ], () => (sk.target === 'enemy' ? withTarget((tg) => act(() => heroSkill(c, run, b, sk.id, tg))) : act(() => heroSkill(c, run, b, sk.id, living()[0] ?? 0))),
        'btn option', { disabled: run.hero.mana < sk.mana })),
      ),
      button('Zurück', playerTurn, 'btn btn-small'),
    );
  }

  function itemMenu() {
    sfx('menu');
    const list = usableItems(c, run);
    actions.replaceChildren(
      h('div', { class: 'battle-list' },
        ...list.map((it) => {
          const n = run.hero.bag.filter((e) => e.item === it.id).reduce((s, e) => s + e.count, 0);
          return button([h('span', { class: 'opt-text' }, it.name, h('small', null, it.description)), h('span', { class: 'opt-badge' }, `×${n}`)],
            () => act(() => heroItem(c, run, b, it.id)), 'btn option');
        }),
      ),
      button('Zurück', playerTurn, 'btn btn-small'),
    );
  }

  function resultPanel(titleText: string, body: (HTMLElement | null)[], onNext: () => void, cls = '') {
    actions.replaceChildren(h('div', { class: `battle-result ${cls}` }, h('h2', null, titleText), ...body.filter(Boolean) as HTMLElement[], button('Weiter', onNext, 'btn btn-primary')));
  }

  function victory() {
    const rewards = applyBattleResult(c, run, b);
    playMusic(null);
    sfx(rewards.changes.some((ch) => ch.type === 'levelUp') ? 'levelup' : 'coin');
    say('Der Kampf ist vorbei.');
    const items = rewards.items.map((id) => {
      const it = c.items[id];
      return h('li', { style: `color:${COLORS[RARITY_COLOR[it?.rarity ?? 'common']]}` }, it?.name ?? id);
    });
    const chips = rewards.changes.filter((ch) => ch.type !== 'item').map((ch) => formatChange(c, ch)).filter((x): x is string => !!x);
    resultPanel(opts.training ? 'Übung beendet' : 'Sieg', [
      opts.training ? h('p', null, 'Keine Beute, keine Wunden – nur Übung.') : null,
      chips.length ? h('ul', { class: 'chips' }, chips.map((x) => h('li', null, x))) : null,
      items.length ? h('ul', { class: 'loot' }, items) : null,
    ], () => opts.onDone('win', ''));
  }

  function defeat() {
    applyBattleResult(c, run, b);
    view.hero.dead = true;
    void view.die(view.hero);
    sfx('death');
    playMusic('death');
    const names = defs.map((d) => d.name).join(', ');
    resultPanel('Gefallen', [h('p', null, `${run.hero.name} fällt im Kampf gegen ${names}.`)], () => opts.onDone('death', `Gefallen im Kampf gegen ${names}`), 'dead');
  }

  function fled() {
    applyBattleResult(c, run, b);
    playMusic(null);
    resultPanel('Entkommen', [h('p', null, 'Du lässt den Kampf hinter dir. Atem holen, weiterziehen.')], () => opts.onDone('flee', ''));
  }

  // debug handle for the screenshot script: lets it time inputs exactly to the cue
  (window as unknown as { battleDebug: unknown }).battleDebug = {
    cue: () => view.cue && { kind: view.cue.plan.spec.kind, impacts: view.cue.plan.impacts, dir: view.cue.plan.dir, start: view.cue.start },
  };

  // ------------------------------------------------------------ boot
  void (async () => {
    const [heroS, ...enemyS] = await Promise.all([heroSheet(c, run.hero), ...b.enemies.map((e) => enemySheet(c.enemies[e.id].sprite ?? e.id))]);
    if (!alive) return;
    view.setActors({ sheet: heroS, hp: b.hero.hp, maxHp: b.hero.maxHp }, b.enemies.map((e, i) => ({ sheet: enemyS[i], hp: e.hp, maxHp: e.maxHp })));
    b.enemies.forEach((e, i) => {
      if (e.hp <= 0) {
        view.enemies[i].alpha = 0;
        view.enemies[i].dead = true;
      }
    });
    view.start();
    requestAnimationFrame(fit);
    playerTurn();
  })();
  updateBars();
  return root;
}

function statusName(s: string): string {
  return ({ stun: 'Betäubt', slow: 'Verlangsamt', blind: 'Geblendet', poison: 'Vergiftet', strength_up: 'Stärker', blessed: 'Gesegnet' } as Record<string, string>)[s] ?? s;
}

function statusChips(st: Record<string, number | undefined>): HTMLElement | null {
  const on = Object.entries(st).filter(([, n]) => n && n > 0);
  return on.length ? h('span', { class: 'small status-chips' }, ' · ' + on.map(([k]) => statusName(k)).join(', ')) : null;
}

/** Enemy definition helper for other screens (bestiary later). */
export function enemyName(c: Content, id: string): string {
  return (c.enemies[id] as EnemyDef | undefined)?.name ?? id;
}
