// Judging of the four defense minigames. Pure: input is a list of timestamped inputs relative to the cue start.
import type { DefenseSpec } from '../types.ts';
import { DEFENSE_WINDOW } from '../stats.ts';

export type Quality = 'miss' | 'good' | 'perfect';
export type Direction = 'left' | 'right' | 'up' | 'down';

/** One player input, time in ms since the cue started (already corrected by the latency offset). */
export type DefenseInput =
  | { type: 'tap'; t: number }
  | { type: 'swipe'; t: number; dir: Direction }
  | { type: 'press'; t: number }
  | { type: 'release'; t: number };

export interface DefensePlan {
  spec: DefenseSpec;
  /** impact times in ms after cue start; one per beat (tap/swipe/hold: one) */
  impacts: number[];
  /** for swipe */
  dir?: Direction;
  /** window half-widths after all multipliers */
  good: number;
  perfect: number;
  /** total duration of the minigame in ms */
  duration: number;
}

export const DEFAULT_TIMING: Record<DefenseSpec['kind'], number> = { tap: 800, swipe: 700, hold: 1400, sequence: 320 };
/** lead-in before the first sequence beat */
const SEQUENCE_LEAD = 700;
/** swipes are judged a little more generously: the gesture takes time to recognise */
const SWIPE_BONUS = 1.25;

export function planDefense(spec: DefenseSpec, windowFactor: number, pickDir: (dirs: Direction[]) => Direction, slow = 1): DefensePlan {
  const timing = (spec.timing ?? DEFAULT_TIMING[spec.kind]) * slow;
  let impacts: number[];
  if (spec.kind === 'sequence') {
    const beats = Math.max(2, spec.beats ?? 3);
    impacts = Array.from({ length: beats }, (_, i) => SEQUENCE_LEAD * slow + i * timing);
  } else impacts = [timing];
  const bonus = spec.kind === 'swipe' ? SWIPE_BONUS : 1;
  const good = DEFENSE_WINDOW.good * windowFactor * bonus;
  const perfect = DEFENSE_WINDOW.perfect * windowFactor * bonus;
  const dir = spec.kind === 'swipe' ? pickDir((spec.directions?.length ? spec.directions : ['left', 'right']) as Direction[]) : undefined;
  return { spec, impacts, dir, good, perfect, duration: impacts[impacts.length - 1] + good + 120 };
}

function grade(delta: number, plan: DefensePlan): Quality {
  const d = Math.abs(delta);
  if (d <= plan.perfect) return 'perfect';
  if (d <= plan.good) return 'good';
  return 'miss';
}

/**
 * Returns one quality per impact. Rules:
 * - tap: the first tap counts (no spamming). Taps long before the window are ignored only if they are more than
 *   2 windows early – a nervous early tap inside that zone counts as a miss.
 * - swipe: first swipe counts; wrong direction = miss.
 * - hold: a press must happen before the impact; the first release after that press is judged.
 * - sequence: each beat takes the closest unused tap within the good window.
 */
export function judgeDefense(plan: DefensePlan, inputs: DefenseInput[]): Quality[] {
  const kind = plan.spec.kind;
  const T = plan.impacts[0];
  if (kind === 'tap') {
    const tap = inputs.find((i) => i.type === 'tap' && i.t >= T - 2 * plan.good - 200);
    return [tap ? grade(tap.t - T, plan) : 'miss'];
  }
  if (kind === 'swipe') {
    const sw = inputs.find((i) => i.type === 'swipe' && i.t >= T - 2 * plan.good - 200) as Extract<DefenseInput, { type: 'swipe' }> | undefined;
    if (!sw || sw.dir !== plan.dir) return ['miss'];
    return [grade(sw.t - T, plan)];
  }
  if (kind === 'hold') {
    const press = inputs.find((i) => i.type === 'press' && i.t < T - plan.good * 0.5);
    if (!press) return ['miss'];
    const rel = inputs.find((i) => i.type === 'release' && i.t > press.t);
    return [rel ? grade(rel.t - T, plan) : 'miss'];
  }
  // sequence
  const taps = inputs.filter((i) => i.type === 'tap').map((i) => i.t);
  const used = new Set<number>();
  return plan.impacts.map((imp) => {
    let best = -1;
    let bestD = Infinity;
    taps.forEach((t, idx) => {
      const d = Math.abs(t - imp);
      if (!used.has(idx) && d <= plan.good && d < bestD) {
        best = idx;
        bestD = d;
      }
    });
    if (best < 0) return 'miss';
    used.add(best);
    return grade(taps[best] - imp, plan);
  });
}

export const DAMAGE_TAKEN: Record<Quality, number> = { miss: 1, good: 0.4, perfect: 0 };
