import type { Condition, Content, RunState } from './types.ts';
import { TIMES } from './types.ts';
import { effectiveStats } from './stats.ts';

export function hasItem(run: RunState, itemId: string): boolean {
  if (run.hero.bag.some((e) => e.item === itemId && e.count > 0)) return true;
  return Object.values(run.hero.equipment).some((e) => e?.item === itemId);
}

export function itemCount(run: RunState, itemId: string): number {
  let n = 0;
  for (const e of run.hero.bag) if (e.item === itemId) n += e.count;
  for (const e of Object.values(run.hero.equipment)) if (e?.item === itemId) n += e.count;
  return n;
}

function asList<T>(v: T | T[] | undefined): T[] | undefined {
  return v === undefined ? undefined : Array.isArray(v) ? v : [v];
}

export function timeOfDay(run: RunState) {
  return TIMES[run.time];
}

export function checkCondition(c: Content, run: RunState, cond: Condition | undefined): boolean {
  if (!cond) return true;
  const regions = asList(cond.region);
  if (regions && !regions.includes(run.region)) return false;
  if (cond.regionTag && !(c.regions[run.region]?.tags ?? []).includes(cond.regionTag)) return false;
  const stories = asList(cond.story);
  if (stories && !stories.includes(run.story)) return false;
  if (cond.minStage !== undefined && run.stage < cond.minStage) return false;
  if (cond.maxStage !== undefined && run.stage > cond.maxStage) return false;
  if (cond.minLevel !== undefined && run.hero.level < cond.minLevel) return false;
  if (cond.maxLevel !== undefined && run.hero.level > cond.maxLevel) return false;
  if (cond.flags && !cond.flags.every((f) => run.flags.includes(f))) return false;
  if (cond.notFlags && cond.notFlags.some((f) => run.flags.includes(f))) return false;
  if (cond.anyFlags && !cond.anyFlags.some((f) => run.flags.includes(f))) return false;
  if (cond.items && !cond.items.every((i) => hasItem(run, i))) return false;
  if (cond.notItems && cond.notItems.some((i) => hasItem(run, i))) return false;
  if (cond.class && !cond.class.includes(run.hero.classId)) return false;
  if (cond.time && !cond.time.includes(timeOfDay(run))) return false;
  if (cond.weather && !cond.weather.includes(run.weather)) return false;
  if (cond.companion !== undefined) {
    const comp = run.hero.companion?.id;
    if (cond.companion === 'none' && comp) return false;
    if (cond.companion === 'any' && !comp) return false;
    if (cond.companion !== 'none' && cond.companion !== 'any' && comp !== cond.companion) return false;
  }
  if (cond.stats) {
    const st = effectiveStats(c, run.hero);
    for (const [k, v] of Object.entries(cond.stats)) if (st[k as keyof typeof st] < (v ?? 0)) return false;
  }
  if (cond.minGold !== undefined && run.hero.gold < cond.minGold) return false;
  return true;
}
