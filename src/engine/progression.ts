import type { Content, HeroState, RunState, StatKey } from './types.ts';
import { maxHp, maxMana } from './stats.ts';
import type { HallOfFameEntry } from './save.ts';

/** Spends one unspent point on a stat. Returns false if not possible. */
export function spendPoint(c: Content, hero: HeroState, stat: StatKey): boolean {
  if (hero.unspentPoints <= 0 || hero.baseStats[stat] >= c.config.statCap) return false;
  const oldMaxMana = maxMana(c, hero);
  hero.baseStats[stat] += 1;
  hero.unspentPoints -= 1;
  // more MAN means a bigger pool: the new capacity starts filled
  hero.mana += maxMana(c, hero) - oldMaxMana;
  hero.hp = Math.min(hero.hp, maxHp(c, hero));
  return true;
}

export function hallEntry(run: RunState): HallOfFameEntry {
  return {
    heroId: run.hero.heroId,
    name: run.hero.name,
    classId: run.hero.classId,
    gender: run.hero.gender,
    level: run.hero.level,
    score: run.score,
    cause: run.ended?.cause ?? '',
    victory: run.ended?.reason === 'victory',
    story: run.story,
    date: new Date().toISOString(),
  };
}
