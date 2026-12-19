import type { Content, HeroState, RunState, Stats, StrandDef, StrandProgress } from './types.ts';
import { START_SLOTS, STRAND_DIFFICULTIES, TIMES } from './types.ts';
import { Rng } from './rng.ts';
import { maxHp, maxMana } from './stats.ts';

export const SAVE_VERSION = 1;

export interface NewRunOptions {
  heroId: string;
  name: string;
  classId: string;
  storyId: string;
  /** extra points chosen at creation (sum must be <= config.startFreePoints) */
  freePoints?: Partial<Stats>;
  seed: number;
}

export function createRun(c: Content, o: NewRunOptions): RunState {
  const cls = c.classes[o.classId];
  const story = c.stories[o.storyId];
  const heroDef = c.heroes[o.heroId];
  if (!cls || !story || !heroDef) throw new Error(`createRun: unknown class/story/hero ${o.classId}/${o.storyId}/${o.heroId}`);
  const rng = new Rng(o.seed);

  const baseStats: Stats = { ...cls.stats };
  let free = c.config.startFreePoints;
  for (const [k, v] of Object.entries(o.freePoints ?? {})) {
    const add = Math.max(0, Math.min(free, v ?? 0));
    baseStats[k as keyof Stats] += add;
    free -= add;
  }

  const hero: HeroState = {
    heroId: o.heroId,
    name: o.name.trim() || heroDef.name,
    gender: heroDef.gender,
    classId: cls.id,
    level: 1,
    xp: 0,
    baseStats,
    unspentPoints: free,
    hp: 0,
    mana: 0,
    gold: 15,
    equipment: {},
    unlockedSlots: [...START_SLOTS],
    bag: [],
    bagSize: c.config.bagSlots,
    skills: [...cls.startSkills],
  };
  for (const itemId of cls.startItems) {
    const def = c.items[itemId];
    if (def.slot && hero.unlockedSlots.includes(def.slot) && !hero.equipment[def.slot]) {
      hero.equipment[def.slot] = { item: itemId, count: 1 };
    } else {
      hero.bag.push({ item: itemId, count: 1 });
    }
  }
  hero.hp = maxHp(c, hero);
  hero.mana = maxMana(c, hero);

  const run: RunState = {
    version: SAVE_VERSION,
    seed: o.seed,
    rng: rng.state,
    startedAt: new Date().toISOString(),
    hero,
    story: story.id,
    stage: 0,
    eventsSinceStage: 0,
    stageTarget: 0,
    region: story.startRegion,
    day: 1,
    time: Math.max(0, TIMES.indexOf(story.startTime ?? 'morning')),
    weather: 'clear',
    weatherLeft: 0,
    flags: [],
    strands: pickStrands(c, story.route, rng),
    recent: [],
    seen: {},
    lastSeenAt: {},
    eventCount: 0,
    chains: [],
    journal: [],
    score: 0,
    kills: {},
    secrets: [],
    achievements: [],
  };
  rollWeather(c, run, rng);
  run.rng = rng.state;
  return run;
}

/** Draw 4–6 side strands that fit the story's route, mixed by difficulty. */
export function pickStrands(c: Content, route: string[], rng: Rng): StrandProgress[] {
  const fits = (s: StrandDef) => s.regions.includes('any') || s.regions.some((r) => route.includes(r));
  const pool = Object.values(c.strands).filter(fits);
  const [min, max] = c.config.sideStrandsPerRun;
  const count = Math.min(pool.length, rng.int(min, max));
  const chosen: StrandDef[] = [];
  for (const d of STRAND_DIFFICULTIES) {
    const ofKind = rng.shuffle(pool.filter((s) => s.difficulty === d));
    chosen.push(...ofKind.slice(0, c.config.strandMix[d] ?? 0));
  }
  const rest = rng.shuffle(pool.filter((s) => !chosen.includes(s)));
  while (chosen.length < count && rest.length) chosen.push(rest.pop()!);
  return chosen.slice(0, count).map((s) => ({ id: s.id, step: 0, state: 'active' as const }));
}

export function rollWeather(c: Content, run: RunState, rng: Rng): void {
  const table = c.regions[run.region]?.weather ?? { clear: 1 };
  const entries = Object.entries(table) as [RunState['weather'], number][];
  run.weather = rng.weighted(entries, ([, w]) => w)?.[0] ?? 'clear';
  const [a, b] = c.config.weatherChangeEvery;
  run.weatherLeft = rng.int(a, b);
}
