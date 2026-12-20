// Event flow: pick event -> show options -> choose -> outcome (maybe combat / next card) -> finish -> pick next.
import type { Change, CombatSpec, Content, Effect, GameEvent, Option, Outcome, RunState, StatKey } from './types.ts';
import { Rng } from './rng.ts';
import { useItem } from './inventory.ts';
import { checkCondition, hasItem } from './conditions.ts';
import { addScore, advanceTime, applyEffects } from './effects.ts';
import { checkChance, effectiveStats, scoreForRiskyCheck } from './stats.ts';
import { rollWeather } from './state.ts';
import { resolveCombat } from './encounter.ts';

export interface OptionView {
  index: number;
  text: string;
  enabled: boolean;
  /** requirement that is not met, e.g. { stat: 'cha', value: 12 } */
  lock?: { stat?: StatKey; value?: number; gold?: number; mana?: number };
  /** success chance in percent for risky options */
  chance?: number;
  checkStat?: StatKey;
}

export interface ChoiceResult {
  text?: string;
  changes: Change[];
  success?: boolean;
  chance?: number;
  combat?: CombatSpec;
  next?: string;
  dead: boolean;
  ended: boolean;
}

export const STRAND_POINTS = { easy: 150, medium: 300, hard: 600 } as const;
export const STAGE_POINTS_PER_INDEX = 100;
/** a strand step needs at least this many events since the last step of the same strand */
const STRAND_GAP = 2;

export class Session {
  readonly c: Content;
  run: RunState;

  constructor(content: Content, run: RunState) {
    this.c = content;
    this.run = run;
  }

  private withRng<T>(fn: (rng: Rng) => T): T {
    const rng = new Rng(this.run.rng);
    const out = fn(rng);
    this.run.rng = rng.state;
    return out;
  }

  /** Uses a consumable from the bag outside combat (draws from the run's RNG). */
  useItem(index: number): ReturnType<typeof useItem> {
    return this.withRng((rng) => useItem(this.c, this.run, rng, index));
  }

  get event(): GameEvent | undefined {
    return this.run.current ? this.c.events[this.run.current] : undefined;
  }

  /** Ensures there is a current event and returns it. */
  ensureEvent(): GameEvent {
    if (!this.run.current) {
      const ev = this.withRng((rng) => pickNextEvent(this.c, this.run, rng));
      this.run.current = ev.id;
      this.run.currentRoot = ev.id;
    }
    return this.event!;
  }

  options(): OptionView[] {
    const ev = this.event;
    if (!ev) return [];
    const out: OptionView[] = [];
    ev.options.forEach((o, index) => {
      if (!checkCondition(this.c, this.run, o.when)) return;
      if (o.cost?.item && !hasItem(this.run, o.cost.item)) return;
      const view: OptionView = { index, text: o.text, enabled: true };
      const lock = requirementLock(this.c, this.run, o);
      if (lock) {
        view.enabled = false;
        view.lock = lock;
      }
      if (o.check) {
        view.chance = this.chanceFor(o);
        view.checkStat = o.check.stat;
      }
      out.push(view);
    });
    return out;
  }

  chanceFor(o: Option): number {
    if (!o.check) return 100;
    const st = effectiveStats(this.c, this.run.hero);
    let value = st[o.check.stat];
    for (const [item, bonus] of Object.entries(o.check.itemBonus ?? {})) if (hasItem(this.run, item)) value += bonus;
    return checkChance(value, o.check.difficulty);
  }

  choose(index: number): ChoiceResult {
    const ev = this.event;
    if (!ev) throw new Error('choose: no current event');
    const view = this.options().find((v) => v.index === index);
    if (!view || !view.enabled) throw new Error(`choose: option ${index} not available`);
    const o = ev.options[index];
    const changes: Change[] = [];
    const h = this.run.hero;

    return this.withRng((rng) => {
      if (o.cost?.gold) {
        h.gold -= o.cost.gold;
        changes.push({ type: 'gold', amount: -o.cost.gold });
      }
      if (o.cost?.mana) {
        h.mana -= o.cost.mana;
        changes.push({ type: 'mana', amount: -o.cost.mana });
      }
      if (o.cost?.item) applyEffects(this.c, this.run, rng, [{ removeItem: o.cost.item, count: 1 }], changes);

      let outcome: Outcome | undefined = o.result;
      let success: boolean | undefined;
      let chance: number | undefined;
      if (o.check) {
        chance = this.chanceFor(o);
        success = rng.chance(chance);
        outcome = success ? o.success : o.failure;
        if (success) addScore(this.run, scoreForRiskyCheck(chance), 'check', changes);
      }
      applyEffects(this.c, this.run, rng, outcome?.effects, changes);

      const found = findCombat(outcome?.effects);
      const combat = found && resolveCombat(this.c, this.run, rng, found);
      const dead = this.run.hero.hp <= 0 && !this.run.ended;
      if (dead) this.die(ev.title);

      const result: ChoiceResult = { text: outcome?.text, changes, success, chance, dead, ended: !!this.run.ended, next: outcome?.next };
      if (dead || this.run.ended) {
        this.run.current = undefined;
        return result;
      }
      this.run.outcome = { title: ev.title, text: outcome?.text, changes, success, chance, next: outcome?.next, ...collectFlags(outcome?.effects) };
      if (combat) {
        this.run.combat = { spec: combat, sourceEvent: ev.id };
        result.combat = combat;
      }
      return result;
    });
  }

  /** Called by the UI after showing the outcome (and after combat). */
  continueAfterOutcome(): void {
    const o = this.run.outcome;
    if (this.run.ended || !o) return;
    if (o.next) {
      this.run.outcome = undefined;
      this.run.current = o.next;
      // flags of intermediate cards carry over to the end of the chain
      this.carry = { hold: this.carry.hold || o.hold, strandFail: this.carry.strandFail || o.strandFail };
      return;
    }
    this.finishEvent();
  }

  private get carry() {
    return this.run.carry ?? { hold: false, strandFail: false };
  }
  private set carry(v: { hold: boolean; strandFail: boolean }) {
    this.run.carry = v;
  }

  /** Combat result from the battle screen (stage 3). */
  endCombat(result: 'win' | 'flee' | 'death', cause = ''): ChoiceResult {
    const spec = this.run.combat?.spec;
    this.run.combat = undefined;
    const changes: Change[] = [];
    if (result === 'death' || !spec) {
      this.die(cause);
      return { changes, dead: true, ended: true };
    }
    const outcome = result === 'win' ? spec.win : spec.flee;
    this.withRng((rng) => applyEffects(this.c, this.run, rng, outcome?.effects, changes));
    const dead = this.run.hero.hp <= 0 && !this.run.ended;
    if (dead) this.die(cause);
    const prev = this.run.outcome;
    if (!dead && prev) {
      // the combat outcome replaces the pre-combat text; `next` of the win/flee outcome wins
      this.run.outcome = {
        ...prev,
        text: outcome?.text,
        changes,
        success: undefined,
        chance: undefined,
        next: outcome?.next ?? prev.next,
        hold: prev.hold || collectFlags(outcome?.effects).hold,
        strandFail: prev.strandFail || collectFlags(outcome?.effects).strandFail,
      };
    }
    return { text: outcome?.text, changes, dead, ended: !!this.run.ended, next: outcome?.next };
  }

  die(cause: string): void {
    this.run.ended = { reason: 'death', cause };
    this.run.current = undefined;
  }

  /** Completes the current top-level event: progress, time, weather. */
  private finishEvent(): void {
    const run = this.run;
    const root = run.currentRoot ? this.c.events[run.currentRoot] : undefined;
    const o = run.outcome;
    const hold = this.carry.hold || !!o?.hold;
    const strandFail = this.carry.strandFail || !!o?.strandFail;
    run.outcome = undefined;
    run.carry = undefined;
    const changes: Change[] = [];
    run.current = undefined;
    run.currentRoot = undefined;
    if (!root) return;

    run.eventCount += 1;
    run.seen[root.id] = (run.seen[root.id] ?? 0) + 1;
    run.lastSeenAt[root.id] = run.eventCount;
    run.recent.push(root.id);
    if (run.recent.length > this.c.config.recentBlock) run.recent.shift();

    if (root.kind === 'stage' && !hold) {
      run.stage = root.stage ?? run.stage + 1;
      addScore(run, STAGE_POINTS_PER_INDEX * run.stage, 'stage', changes);
      run.eventsSinceStage = 0;
      const [a, b] = this.c.config.eventsBetweenStages;
      run.stageTarget = this.withRng((rng) => rng.int(a, b));
    } else {
      run.eventsSinceStage += 1;
    }

    if (root.kind === 'strand' && root.strand) {
      const p = run.strands.find((s) => s.id === root.strand);
      if (p && p.state === 'active') {
        if (strandFail) p.state = 'failed';
        else if (!hold) {
          p.step += 1;
          const def = this.c.strands[p.id];
          if (p.step >= def.steps.length) {
            p.state = 'done';
            addScore(run, STRAND_POINTS[def.difficulty], 'strand', changes);
          }
        }
      }
    }

    advanceTime(run, 1, changes);
    run.weatherLeft -= 1;
    if (run.weatherLeft <= 0) this.withRng((rng) => rollWeather(this.c, run, rng));
  }
}

function requirementLock(c: Content, run: RunState, o: Option): OptionView['lock'] | undefined {
  const r = o.requires;
  if (r?.stats) {
    const st = effectiveStats(c, run.hero);
    for (const [k, v] of Object.entries(r.stats)) {
      if (st[k as StatKey] < (v ?? 0)) return { stat: k as StatKey, value: v };
    }
  }
  if (r?.gold !== undefined && run.hero.gold < r.gold) return { gold: r.gold };
  if (o.cost?.gold !== undefined && run.hero.gold < o.cost.gold) return { gold: o.cost.gold };
  if (r?.mana !== undefined && run.hero.mana < r.mana) return { mana: r.mana };
  if (o.cost?.mana !== undefined && run.hero.mana < o.cost.mana) return { mana: o.cost.mana };
  return undefined;
}

function findCombat(effects: Effect[] | undefined): CombatSpec | undefined {
  for (const e of effects ?? []) if ('combat' in e) return e.combat;
  return undefined;
}

function collectFlags(effects: Effect[] | undefined) {
  return {
    hold: (effects ?? []).some((e) => 'hold' in e),
    strandFail: (effects ?? []).some((e) => 'strandFail' in e),
  };
}

// ---------- Selection ----------

export function isEligible(c: Content, run: RunState, ev: GameEvent): boolean {
  return checkCondition(c, run, ev.when);
}

/** Events that could be drawn as side content right now (side events + strand steps). */
export function sidePool(c: Content, run: RunState): GameEvent[] {
  const pool: GameEvent[] = [];
  for (const ev of Object.values(c.events)) {
    if (ev.kind !== 'side') continue;
    if (run.recent.includes(ev.id)) continue;
    if ((ev.once ?? false) && run.seen[ev.id]) continue;
    if (ev.cooldown && run.lastSeenAt[ev.id] !== undefined && run.eventCount - run.lastSeenAt[ev.id] < ev.cooldown) continue;
    if (!isEligible(c, run, ev)) continue;
    pool.push(ev);
  }
  for (const p of run.strands) {
    if (p.state !== 'active') continue;
    const def = c.strands[p.id];
    if (run.stage < def.window[0] || run.stage > def.window[1]) continue;
    if (!def.regions.includes('any') && !def.regions.includes(run.region)) continue;
    const ev = c.events[def.steps[p.step]];
    if (!ev) continue;
    const lastStep = Math.max(-Infinity, ...def.steps.map((id) => run.lastSeenAt[id] ?? -Infinity));
    if (run.eventCount - lastStep < STRAND_GAP) continue;
    if (isEligible(c, run, ev)) pool.push(ev);
  }
  return pool;
}

export function eventWeight(run: RunState, ev: GameEvent): number {
  const base = ev.weight ?? 10;
  if (ev.kind === 'strand') return base * 1.5;
  return base / (1 + (run.seen[ev.id] ?? 0));
}

export function nextStageEvent(c: Content, run: RunState): GameEvent | undefined {
  return Object.values(c.events).find(
    (ev) => ev.kind === 'stage' && ev.story === run.story && ev.stage === run.stage + 1 && isEligible(c, run, ev),
  );
}

export function pickNextEvent(c: Content, run: RunState, rng: Rng): GameEvent {
  // 1. due chain events
  const dueIdx = run.chains.findIndex((ch) => ch.at <= run.eventCount && c.events[ch.event] && isEligible(c, run, c.events[ch.event]));
  if (dueIdx >= 0) {
    const [due] = run.chains.splice(dueIdx, 1);
    return c.events[due.event];
  }
  // 2. main story stage
  if (run.eventsSinceStage >= run.stageTarget) {
    const stage = nextStageEvent(c, run);
    if (stage) return stage;
  }
  // 3. side events and strand steps
  const pool = sidePool(c, run);
  const picked = rng.weighted(pool, (ev) => eventWeight(run, ev));
  if (picked) return picked;
  // 4. fallback
  const fallbacks = Object.values(c.events).filter((ev) => ev.kind === 'fallback' && isEligible(c, run, ev));
  const fb = rng.weighted(fallbacks, (ev) => ev.weight ?? 10);
  if (fb) return fb;
  throw new Error(`No event available (region ${run.region}, stage ${run.stage})`);
}
