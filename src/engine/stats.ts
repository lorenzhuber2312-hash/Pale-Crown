// Formulas from docs/GLIEDERUNG.md section 7. Keep numbers here in sync with the doc.
import type { Content, HeroState, InventoryEntry, ItemDef, Slot, StatKey, Stats } from './types.ts';
import { STAT_KEYS } from './types.ts';

/** Each forge level adds 10 % to an item's numeric values. */
export function forgeFactor(entry: InventoryEntry | undefined): number {
  return 1 + 0.1 * (entry?.plus ?? 0);
}

export function equippedItems(c: Content, hero: HeroState): { slot: Slot; entry: InventoryEntry; def: ItemDef }[] {
  const out: { slot: Slot; entry: InventoryEntry; def: ItemDef }[] = [];
  for (const [slot, entry] of Object.entries(hero.equipment) as [Slot, InventoryEntry | undefined][]) {
    if (!entry) continue;
    const def = c.items[entry.item];
    if (def) out.push({ slot, entry, def });
  }
  return out;
}

export function effectiveStats(c: Content, hero: HeroState): Stats {
  const s: Stats = { ...hero.baseStats };
  for (const { entry, def } of equippedItems(c, hero)) {
    if (!def.stats) continue;
    const f = forgeFactor(entry);
    for (const k of STAT_KEYS) {
      const v = def.stats[k];
      if (v) s[k] += v > 0 ? Math.round(v * f) : v;
    }
  }
  for (const k of STAT_KEYS) s[k] = Math.max(0, s[k]);
  return s;
}

export function maxHp(c: Content, hero: HeroState): number {
  const cls = c.classes[hero.classId];
  let hp = cls.hp.base + (hero.level - 1) * cls.hp.perLevel;
  for (const { entry, def } of equippedItems(c, hero)) hp += Math.round((def.hp ?? 0) * forgeFactor(entry));
  return Math.max(1, hp);
}

export function maxMana(c: Content, hero: HeroState): number {
  const st = effectiveStats(c, hero);
  let mana = 4 + 2 * st.man;
  for (const { def } of equippedItems(c, hero)) mana += def.maxMana ?? 0;
  return Math.max(0, mana);
}

export function armorValue(c: Content, hero: HeroState): number {
  let a = 0;
  for (const { entry, def } of equippedItems(c, hero)) a += Math.round((def.armor ?? 0) * forgeFactor(entry));
  return a;
}

/** Damage reduction in [0, 1): R / (R + 25) */
export function armorReduction(armor: number): number {
  return armor <= 0 ? 0 : armor / (armor + 25);
}

export function xpForNextLevel(level: number): number {
  return Math.round(40 * Math.pow(level, 1.5));
}

/** Success chance in percent for a check: 50 + 5 * (value - difficulty), clamped 5..95 */
export function checkChance(value: number, difficulty: number): number {
  return Math.max(5, Math.min(95, 50 + 5 * (value - difficulty)));
}

export function critChance(dex: number): number {
  return 5 + 0.5 * dex;
}

/** Weapon damage bonus from the scaling stat. */
export function statDamageBonus(stats: Stats, stat: StatKey): number {
  return Math.floor(stats[stat] / 2);
}

export const DEFENSE_DIFFICULTY = { veryEasy: 2.0, easy: 1.5, normal: 1.0, hard: 0.7 } as const;
export type DefenseDifficulty = keyof typeof DEFENSE_DIFFICULTY;

/** Base windows in ms (half width around the impact time). */
export const DEFENSE_WINDOW = { good: 150, perfect: 50 } as const;

/** Total multiplier for the defense windows, capped at 2.5. */
export function defenseWindowFactor(difficulty: DefenseDifficulty, dex: number, itemBonusPercent: number): number {
  const f = DEFENSE_DIFFICULTY[difficulty] * (1 + 0.005 * dex + itemBonusPercent / 100);
  return Math.min(2.5, f);
}

export function scoreForRiskyCheck(chancePercent: number): number {
  return Math.round(2 * (100 - chancePercent));
}
