import type { Change, Content, Effect, RunState, Slot } from './types.ts';
export type { Change } from './types.ts';
import type { Rng } from './rng.ts';
import { maxHp, maxMana, xpForNextLevel } from './stats.ts';
import { rollWeather } from './state.ts';
import { itemCount } from './conditions.ts';

export const SECRET_POINTS = 150;
/** reaching an ending: +2000, a companion who lived to see it +300, then the run's score × 1.25 */
export const ENDING_POINTS = 2000;
export const COMPANION_POINTS = 300;
export const ENDING_FACTOR = 1.25;

export function addScore(run: RunState, amount: number, reason: string, log: Change[]): void {
  if (amount <= 0) return;
  run.score += amount;
  log.push({ type: 'score', amount, reason });
}

export function gainXp(c: Content, run: RunState, amount: number, log: Change[]): void {
  const h = run.hero;
  h.xp += amount;
  log.push({ type: 'xp', amount });
  while (h.level < c.config.maxLevel && h.xp >= xpForNextLevel(h.level)) {
    h.xp -= xpForNextLevel(h.level);
    h.level += 1;
    h.unspentPoints += c.config.pointsPerLevel;
    h.hp = Math.min(maxHp(c, h), h.hp + c.classes[h.classId].hp.perLevel);
    log.push({ type: 'levelUp', level: h.level });
    for (const [skill, lvl] of Object.entries(c.classes[h.classId].levelSkills ?? {})) {
      if (lvl === h.level && !h.skills.includes(skill)) {
        h.skills.push(skill);
        log.push({ type: 'skill', id: skill });
      }
    }
  }
}

export function addItem(c: Content, run: RunState, itemId: string, count: number): void {
  const def = c.items[itemId];
  const stack = def?.consumable || def?.story;
  const existing = stack ? run.hero.bag.find((e) => e.item === itemId) : undefined;
  if (existing) existing.count += count;
  else if (stack) run.hero.bag.push({ item: itemId, count });
  else for (let i = 0; i < count; i++) run.hero.bag.push({ item: itemId, count: 1 });
}

export function removeItem(run: RunState, itemId: string, count: number): number {
  let left = count;
  for (const e of run.hero.bag) {
    if (e.item !== itemId || left <= 0) continue;
    const take = Math.min(e.count, left);
    e.count -= take;
    left -= take;
  }
  run.hero.bag = run.hero.bag.filter((e) => e.count > 0);
  for (const [slot, e] of Object.entries(run.hero.equipment)) {
    if (left > 0 && e?.item === itemId) {
      delete run.hero.equipment[slot as Slot];
      left -= 1;
    }
  }
  return count - left;
}

/** Applies effects in order. Combat effects are not resolved here: the session stores them as pending. */
export function applyEffects(c: Content, run: RunState, rng: Rng, effects: Effect[] | undefined, log: Change[]): void {
  const h = run.hero;
  for (const e of effects ?? []) {
    if ('hp' in e) {
      const before = h.hp;
      h.hp = Math.max(0, Math.min(maxHp(c, h), h.hp + e.hp));
      log.push({ type: 'hp', amount: h.hp - before });
    } else if ('mana' in e) {
      const before = h.mana;
      h.mana = Math.max(0, Math.min(maxMana(c, h), h.mana + e.mana));
      log.push({ type: 'mana', amount: h.mana - before });
    } else if ('gold' in e) {
      const amount = Math.max(-h.gold, e.gold);
      h.gold += amount;
      log.push({ type: 'gold', amount });
    } else if ('xp' in e) {
      gainXp(c, run, e.xp, log);
    } else if ('item' in e) {
      addItem(c, run, e.item, e.count ?? 1);
      log.push({ type: 'item', item: e.item, count: e.count ?? 1 });
    } else if ('removeItem' in e) {
      const n = removeItem(run, e.removeItem, e.count ?? itemCount(run, e.removeItem));
      if (n > 0) log.push({ type: 'removeItem', item: e.removeItem, count: n });
    } else if ('flag' in e) {
      if (!run.flags.includes(e.flag)) run.flags.push(e.flag);
    } else if ('clearFlag' in e) {
      run.flags = run.flags.filter((f) => f !== e.clearFlag);
    } else if ('combat' in e) {
      log.push({ type: 'combat' });
    } else if ('companion' in e) {
      const def = c.companions[e.companion];
      h.companion = { id: def.id, hp: def.hp };
      log.push({ type: 'companion', id: def.id });
    } else if ('removeCompanion' in e) {
      if (h.companion) log.push({ type: 'companionLeft', id: h.companion.id });
      h.companion = undefined;
    } else if ('travel' in e) {
      run.region = e.travel;
      rollWeather(c, run, rng);
      log.push({ type: 'travel', region: e.travel });
    } else if ('time' in e) {
      advanceTime(run, e.time, log);
    } else if ('rest' in e) {
      h.hp = maxHp(c, h);
      h.mana = maxMana(c, h);
      if (run.time !== 0) {
        run.day += 1;
        run.time = 0;
      }
      log.push({ type: 'rest' });
    } else if ('journal' in e) {
      run.journal.push({ day: run.day, text: e.journal });
      log.push({ type: 'journal', text: e.journal });
    } else if ('chain' in e) {
      run.chains.push({ event: e.chain.event, at: run.eventCount + rng.int(e.chain.after[0], e.chain.after[1]) });
    } else if ('unlockSlot' in e) {
      if (!h.unlockedSlots.includes(e.unlockSlot)) h.unlockedSlots.push(e.unlockSlot);
      log.push({ type: 'slot', slot: e.unlockSlot });
    } else if ('bagSlots' in e) {
      h.bagSize += e.bagSlots;
      log.push({ type: 'bag', amount: e.bagSlots });
    } else if ('score' in e) {
      addScore(run, e.score, e.reason, log);
    } else if ('achievement' in e) {
      if (!run.achievements.includes(e.achievement)) {
        run.achievements.push(e.achievement);
        log.push({ type: 'achievement', id: e.achievement });
      }
    } else if ('learnSkill' in e) {
      if (!h.skills.includes(e.learnSkill)) {
        h.skills.push(e.learnSkill);
        log.push({ type: 'skill', id: e.learnSkill });
      }
    } else if ('secret' in e) {
      if (!run.secrets.includes(e.secret)) {
        run.secrets.push(e.secret);
        log.push({ type: 'secret', id: e.secret });
        addScore(run, SECRET_POINTS, 'secret', log);
      }
    } else if ('shop' in e) {
      log.push({ type: 'shop', id: e.shop });
    } else if ('forge' in e) {
      log.push({ type: 'forge' });
    } else if ('purify' in e) {
      let count = 0;
      for (const entry of Object.values(h.equipment)) {
        if (entry && c.items[entry.item]?.rarity === 'cursed' && !entry.purified) {
          entry.purified = true;
          count += 1;
        }
      }
      log.push({ type: 'purify', count });
    } else if ('endRun' in e) {
      addScore(run, ENDING_POINTS, 'ending', log);
      if (h.companion && h.companion.hp > 0) addScore(run, COMPANION_POINTS, 'companion', log);
      addScore(run, Math.round(run.score * (ENDING_FACTOR - 1)), 'ending', log);
      run.ended = { reason: 'victory', cause: e.endRun, ending: e.endRun };
    }
    // strandFail and hold are read by the session when the event finishes.
    if (h.hp <= 0 && !run.ended) {
      log.push({ type: 'death' });
      return;
    }
  }
}

export const DAY_POINTS = 30;

/** Moves the clock by `steps` quarters of a day. Natural day changes give day points. */
export function advanceTime(run: RunState, steps: number, log: Change[]): void {
  for (let i = 0; i < steps; i++) {
    run.time += 1;
    if (run.time > 3) {
      run.time = 0;
      run.day += 1;
      addScore(run, DAY_POINTS, 'day', log);
    }
  }
}
