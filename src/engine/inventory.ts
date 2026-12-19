// Inventory rules: bag capacity, equip/unequip, curses, using and discarding items,
// forge chances and trade prices. Formulas: docs/GLIEDERUNG.md section 7.
import type { Change, Content, HeroState, InventoryEntry, ItemDef, RunState, Slot, StatKey, Stats } from './types.ts';
import { STAT_KEYS } from './types.ts';
import type { Rng } from './rng.ts';
import { applyEffects } from './effects.ts';
import { armorValue, effectiveStats, forgeFactor, maxHp, maxMana } from './stats.ts';

/** Story items are kept apart and never take a bag slot. */
export function takesBagSlot(c: Content, entry: InventoryEntry): boolean {
  return !c.items[entry.item]?.story;
}

export function bagUsed(c: Content, hero: HeroState): number {
  return hero.bag.filter((e) => takesBagSlot(c, e)).length;
}

/** How many entries must leave the bag before the run may go on. */
export function bagOverflow(c: Content, hero: HeroState): number {
  return Math.max(0, bagUsed(c, hero) - hero.bagSize);
}

/** Slots an item can go into, among the unlocked ones. Trinkets fit both trinket slots. */
export function slotsFor(def: ItemDef | undefined, hero: HeroState): Slot[] {
  if (!def?.slot) return [];
  const wanted: Slot[] = def.slot === 'trinket' || def.slot === 'trinket2' ? ['trinket', 'trinket2'] : [def.slot];
  return wanted.filter((s) => hero.unlockedSlots.includes(s));
}

export function isCurseLocked(c: Content, entry: InventoryEntry | undefined): boolean {
  return !!entry && c.items[entry.item]?.rarity === 'cursed' && !entry.purified;
}

export type InventoryError = 'noSlot' | 'cursed' | 'bagFull' | 'story' | 'notUsable' | 'noCurse' | 'missing';

export const INVENTORY_ERROR_TEXT: Record<InventoryError, string> = {
  noSlot: 'Dafür hast du keinen freien Platz.',
  cursed: 'Der Fluch hält es fest. Nur eine Läuterung löst ihn.',
  bagFull: 'Die Tasche ist voll.',
  story: 'Das gibst du nicht her.',
  notUsable: 'Das lässt sich nicht benutzen.',
  noCurse: 'Auf deiner Ausrüstung liegt kein Fluch.',
  missing: 'Den Gegenstand gibt es nicht mehr.',
};

/** Picks the target slot: a free one first, otherwise the first one not held by a curse. */
export function equipTarget(c: Content, hero: HeroState, def: ItemDef | undefined): Slot | InventoryError {
  const slots = slotsFor(def, hero);
  if (!slots.length) return 'noSlot';
  const free = slots.find((s) => !hero.equipment[s]);
  if (free) return free;
  const swappable = slots.find((s) => !isCurseLocked(c, hero.equipment[s]));
  return swappable ?? 'cursed';
}

/** Equips the bag entry at `index`. A replaced item goes back into the bag. */
export function equip(c: Content, hero: HeroState, index: number, slot?: Slot): InventoryError | null {
  const entry = hero.bag[index];
  if (!entry) return 'missing';
  const def = c.items[entry.item];
  const picked = slot ?? equipTarget(c, hero, def);
  if (picked in INVENTORY_ERROR_TEXT) return picked as InventoryError;
  const target = picked as Slot;
  if (!slotsFor(def, hero).includes(target)) return 'noSlot';
  const old = hero.equipment[target];
  if (isCurseLocked(c, old)) return 'cursed';
  keepPools(c, hero, () => {
    const taken: InventoryEntry = { ...entry, count: 1 };
    if (entry.count > 1) entry.count -= 1;
    else hero.bag.splice(index, 1);
    hero.equipment[target] = taken;
    if (old) hero.bag.splice(Math.min(index, hero.bag.length), 0, old);
  });
  return null;
}

export function unequip(c: Content, hero: HeroState, slot: Slot): InventoryError | null {
  const entry = hero.equipment[slot];
  if (!entry) return 'missing';
  if (isCurseLocked(c, entry)) return 'cursed';
  if (bagUsed(c, hero) >= hero.bagSize) return 'bagFull';
  keepPools(c, hero, () => {
    delete hero.equipment[slot];
    hero.bag.push(entry);
  });
  return null;
}

/** Throws away one bag entry (the whole stack). Story items stay. */
export function discard(c: Content, hero: HeroState, index: number): InventoryError | null {
  const entry = hero.bag[index];
  if (!entry) return 'missing';
  if (c.items[entry.item]?.story) return 'story';
  hero.bag.splice(index, 1);
  return null;
}

/** Uses a consumable outside combat. */
export function useItem(c: Content, run: RunState, rng: Rng, index: number): { error: InventoryError | null; changes: Change[] } {
  const entry = run.hero.bag[index];
  const def = entry && c.items[entry.item];
  if (!entry || !def) return { error: 'missing', changes: [] };
  if (!def.consumable || !def.use?.length) return { error: 'notUsable', changes: [] };
  const purifies = def.use.some((e) => 'purify' in e);
  if (purifies && !Object.values(run.hero.equipment).some((e) => isCurseLocked(c, e))) return { error: 'noCurse', changes: [] };
  entry.count -= 1;
  if (entry.count <= 0) run.hero.bag.splice(index, 1);
  const changes: Change[] = [];
  applyEffects(c, run, rng, def.use, changes);
  return { error: null, changes };
}

/** HP and mana keep their missing amount when the maximum changes, and never exceed it. */
function keepPools(c: Content, hero: HeroState, change: () => void): void {
  const hpMissing = maxHp(c, hero) - hero.hp;
  const manaMissing = maxMana(c, hero) - hero.mana;
  change();
  hero.hp = Math.max(1, Math.min(maxHp(c, hero), maxHp(c, hero) - hpMissing));
  hero.mana = Math.max(0, Math.min(maxMana(c, hero), maxMana(c, hero) - manaMissing));
}

// ---------- comparing ----------

export interface HeroNumbers {
  stats: Stats;
  hp: number;
  mana: number;
  armor: number;
  damage: [number, number] | null;
  defenseWindow: number;
}

export function heroNumbers(c: Content, hero: HeroState): HeroNumbers {
  const weapon = hero.equipment.weapon;
  const wdef = weapon && c.items[weapon.item];
  const stats = effectiveStats(c, hero);
  let damage: [number, number] | null = null;
  if (wdef?.damage) {
    const f = forgeFactor(weapon);
    const bonus = Math.floor(stats[wdef.scaling ?? 'str'] / 2);
    damage = [Math.round(wdef.damage[0] * f) + bonus, Math.round(wdef.damage[1] * f) + bonus];
  }
  let defenseWindow = 0;
  for (const e of Object.values(hero.equipment)) defenseWindow += (e && c.items[e.item]?.defenseWindow) ?? 0;
  return { stats, hp: maxHp(c, hero), mana: maxMana(c, hero), armor: armorValue(c, hero), damage, defenseWindow };
}

export interface Delta {
  key: StatKey | 'hp' | 'mana' | 'armor' | 'damage' | 'defenseWindow';
  amount: number;
}

/** What changes if the bag entry at `index` were equipped (or the slot emptied). */
export function previewEquip(c: Content, hero: HeroState, action: { equip: number } | { unequip: Slot }): Delta[] {
  const before = heroNumbers(c, hero);
  const copy: HeroState = structuredClone(hero);
  const err = 'equip' in action ? equip(c, copy, action.equip) : forceUnequip(copy, action.unequip);
  if (err) return [];
  const after = heroNumbers(c, copy);
  const out: Delta[] = [];
  const push = (key: Delta['key'], a: number, b: number) => { if (a !== b) out.push({ key, amount: b - a }); };
  for (const k of STAT_KEYS) push(k, before.stats[k], after.stats[k]);
  push('hp', before.hp, after.hp);
  push('mana', before.mana, after.mana);
  push('armor', before.armor, after.armor);
  const avg = (d: [number, number] | null) => (d ? (d[0] + d[1]) / 2 : 0);
  push('damage', avg(before.damage), avg(after.damage));
  push('defenseWindow', before.defenseWindow, after.defenseWindow);
  return out;
}

function forceUnequip(hero: HeroState, slot: Slot): null {
  delete hero.equipment[slot];
  return null;
}

// ---------- forge and trade ----------

export const MAX_FORGE = 5;

/** Success chance in percent for the next forge level: +1..+3 safe, +4 70 %, +5 45 %. */
export function forgeChance(currentPlus: number): number {
  const next = currentPlus + 1;
  if (next > MAX_FORGE) return 0;
  return next <= 3 ? 100 : next === 4 ? 70 : 45;
}

/** Rolls a forge attempt. On failure only the material is lost (the caller takes it). */
export function forge(entry: InventoryEntry, rng: Rng): boolean {
  const chance = forgeChance(entry.plus ?? 0);
  if (chance <= 0) return false;
  const ok = chance >= 100 || rng.chance(chance);
  if (ok) entry.plus = (entry.plus ?? 0) + 1;
  return ok;
}

/** Charisma discount in percent: 1 % per point above 10, at most 20 %. */
export function charismaDiscount(cha: number): number {
  return Math.max(0, Math.min(20, cha - 10));
}

/** Buying price: base × town factor × daily swing × weather × charisma discount. */
export function buyPrice(base: number, factors: { town?: number; swing?: number; weather?: number; cha: number }): number {
  const f = (factors.town ?? 1) * (factors.swing ?? 1) * (factors.weather ?? 1) * (1 - charismaDiscount(factors.cha) / 100);
  return Math.max(1, Math.round(base * f));
}

/** Selling gives 40 % of the price; forged items are worth more. Story items cannot be sold. */
export function sellPrice(def: ItemDef, entry?: InventoryEntry): number {
  if (def.story || !def.price) return 0;
  return Math.max(1, Math.round(def.price * forgeFactor(entry) * 0.4));
}
