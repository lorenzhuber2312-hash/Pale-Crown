// Random encounters: enemies of the current region inside the danger window of the current stage.
import type { CombatSpec, Content, EnemyDef, RunState } from './types.ts';
import type { Rng } from './rng.ts';

/** how far the window moves up for an early strong enemy */
export const STRONG_SHIFT = 3;

export function dangerWindow(c: Content, stage: number): [number, number] {
  const table = c.config.dangerByStage;
  return table[Math.max(0, Math.min(stage, table.length - 1))];
}

/** Enemies that may appear at random here (no bosses, region or 'any'). */
export function encounterCandidates(c: Content, run: RunState, spec: NonNullable<CombatSpec['encounter']>): EnemyDef[] {
  return Object.values(c.enemies).filter((e) => {
    if (e.boss) return false;
    if (spec.pool) return spec.pool.includes(e.id);
    if (!e.regions.includes(run.region) && !e.regions.includes('any')) return false;
    if (spec.family && !spec.family.includes(e.family ?? '')) return false;
    return true;
  });
}

/** Picks one enemy with a tier inside [lo, hi]; if none fits, the nearest tier wins (weaker first). */
function pickInWindow(rng: Rng, cands: EnemyDef[], lo: number, hi: number): EnemyDef | undefined {
  const inside = cands.filter((e) => e.tier >= lo && e.tier <= hi);
  if (inside.length) return rng.pick(inside);
  const dist = (e: EnemyDef) => (e.tier < lo ? lo - e.tier : (e.tier - hi) * 1.5);
  const best = Math.min(...cands.map(dist));
  return rng.pick(cands.filter((e) => dist(e) === best));
}

/** Returns a spec with concrete enemies; fixed specs are returned unchanged. */
export function resolveCombat(c: Content, run: RunState, rng: Rng, spec: CombatSpec): CombatSpec & { enemies: string[] } {
  if (spec.enemies?.length || !spec.encounter) return { ...spec, enemies: spec.enemies ?? [] };
  const enc = spec.encounter;
  const cands = encounterCandidates(c, run, enc);
  if (!cands.length) throw new Error(`encounter: no enemies for region ${run.region}`);
  let [lo, hi] = dangerWindow(c, run.stage);
  lo += enc.danger ?? 0;
  hi += enc.danger ?? 0;
  const [cmin, cmax] = enc.count ?? [1, 1];
  let n = rng.int(cmin, cmax);
  const strong = !enc.pool && rng.chance(c.config.earlyDangerChance);
  if (strong) {
    lo += STRONG_SHIFT;
    hi += STRONG_SHIFT;
    n = 1;
  }
  // groups are drawn a little weaker per extra enemy
  const shift = n - 1;
  const enemies: string[] = [];
  for (let i = 0; i < n; i++) {
    const e = pickInWindow(rng, cands, Math.max(1, lo - shift), Math.max(1, hi - shift));
    if (e) enemies.push(e.id);
  }
  return { ...spec, enemies, ...(strong ? { strong: true, canFlee: true } : {}) };
}
