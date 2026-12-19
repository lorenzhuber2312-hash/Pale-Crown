import { describe, expect, it } from 'vitest';
import { content, newSession } from './helpers.ts';
import { Rng } from '../src/engine/rng.ts';
import { maxHp } from '../src/engine/stats.ts';
import type { Content } from '../src/engine/types.ts';
import { applyEffects, addItem } from '../src/engine/effects.ts';
import {
  bagOverflow, bagUsed, buyPrice, charismaDiscount, discard, equip, forge, forgeChance, previewEquip, sellPrice, unequip, useItem,
} from '../src/engine/inventory.ts';

function withTestItems(): Content {
  const c = structuredClone(content);
  c.items.cursed_blade = { id: 'cursed_blade', name: 'Test', description: '', rarity: 'cursed', slot: 'weapon', damage: [9, 12], scaling: 'str', stats: { wis: -3 } };
  c.items.ring_a = { id: 'ring_a', name: 'A', description: '', rarity: 'rare', slot: 'trinket', stats: { int: 2 } };
  c.items.ring_b = { id: 'ring_b', name: 'B', description: '', rarity: 'rare', slot: 'trinket', stats: { wis: 2 } };
  return c;
}

describe('inventory', () => {
  it('story items take no bag slot', () => {
    const s = newSession(1, 'ranger');
    const story = s.run.hero.bag.filter((e) => content.items[e.item].story).length;
    expect(story).toBeGreaterThan(0);
    expect(bagUsed(content, s.run.hero)).toBe(s.run.hero.bag.length - story);
  });

  it('equip swaps the old item into the bag and keeps missing HP', () => {
    const s = newSession(2, 'mercenary');
    const h = s.run.hero;
    addItem(content, s.run, 'leather_jerkin', 1);
    h.hp -= 5;
    const idx = h.bag.findIndex((e) => e.item === 'leather_jerkin');
    expect(previewEquip(content, h, { equip: idx }).length).toBeGreaterThan(0);
    expect(equip(content, h, idx)).toBeNull();
    expect(h.equipment.armor?.item).toBe('leather_jerkin');
    expect(h.bag.some((e) => e.item === 'padded_gambeson')).toBe(true);
    // gambeson gave +4 HP: the maximum drops by 4 while 5 HP stay missing
    expect(h.hp).toBe(maxHp(content, h) - 5);
  });

  it('unequip needs bag space', () => {
    const s = newSession(3, 'mercenary');
    const h = s.run.hero;
    h.bagSize = bagUsed(content, h);
    expect(unequip(content, h, 'weapon')).toBe('bagFull');
    h.bagSize += 1;
    expect(unequip(content, h, 'weapon')).toBeNull();
    expect(h.equipment.weapon).toBeUndefined();
  });

  it('trinkets fill the second trinket slot when it is unlocked', () => {
    const c = withTestItems();
    const s = newSession(4, 'pilgrim');
    const h = s.run.hero;
    h.unlockedSlots.push('trinket2');
    addItem(c, s.run, 'ring_a', 1);
    expect(equip(c, h, h.bag.findIndex((e) => e.item === 'ring_a'))).toBeNull();
    expect(h.equipment.trinket2?.item).toBe('ring_a');
  });

  it('cursed items cannot be taken off until purified', () => {
    const c = withTestItems();
    const s = newSession(5, 'mercenary');
    const h = s.run.hero;
    addItem(c, s.run, 'cursed_blade', 1);
    expect(equip(c, h, h.bag.findIndex((e) => e.item === 'cursed_blade'))).toBeNull();
    expect(unequip(c, h, 'weapon')).toBe('cursed');
    addItem(c, s.run, 'worn_longsword', 1);
    expect(equip(c, h, h.bag.findIndex((e) => e.item === 'worn_longsword'))).toBe('cursed');
    const log: never[] = [];
    applyEffects(c, s.run, new Rng(1), [{ purify: true }], log);
    expect(unequip(c, h, 'weapon')).toBeNull();
  });

  it('story items cannot be discarded, others can', () => {
    const s = newSession(6, 'ranger');
    const h = s.run.hero;
    const story = h.bag.findIndex((e) => content.items[e.item].story);
    expect(discard(content, h, story)).toBe('story');
    addItem(content, s.run, 'healing_potion', 2);
    const n = h.bag.length;
    expect(discard(content, h, h.bag.findIndex((e) => e.item === 'healing_potion'))).toBeNull();
    expect(h.bag.length).toBe(n - 1);
  });

  it('using a potion heals and removes one from the stack', () => {
    const s = newSession(7, 'ranger');
    const h = s.run.hero;
    addItem(content, s.run, 'healing_potion', 2);
    h.hp = 5;
    const idx = h.bag.findIndex((e) => e.item === 'healing_potion');
    const r = useItem(content, s.run, new Rng(1), idx);
    expect(r.error).toBeNull();
    expect(h.hp).toBeGreaterThan(5);
    expect(h.bag.find((e) => e.item === 'healing_potion')?.count).toBe(1);
  });

  it('purifying water is kept when nothing is cursed, and lifts a curse otherwise', () => {
    const s = newSession(8, 'mercenary');
    const h = s.run.hero;
    addItem(content, s.run, 'purifying_water', 1);
    expect(s.useItem(h.bag.findIndex((e) => e.item === 'purifying_water')).error).toBe('noCurse');
    expect(h.bag.some((e) => e.item === 'purifying_water')).toBe(true);
    addItem(content, s.run, 'gravedigger_scythe', 1);
    expect(equip(content, h, h.bag.findIndex((e) => e.item === 'gravedigger_scythe'))).toBeNull();
    expect(unequip(content, h, 'weapon')).toBe('cursed');
    expect(s.useItem(h.bag.findIndex((e) => e.item === 'purifying_water')).error).toBeNull();
    expect(unequip(content, h, 'weapon')).toBeNull();
  });

  it('overflow counts entries beyond the bag size', () => {
    const s = newSession(8, 'ranger');
    const h = s.run.hero;
    h.bagSize = bagUsed(content, h) - 2;
    expect(bagOverflow(content, h)).toBe(2);
  });
});

describe('forge and trade', () => {
  it('forge chances follow the outline', () => {
    expect([0, 1, 2, 3, 4, 5].map(forgeChance)).toEqual([100, 100, 100, 70, 45, 0]);
  });
  it('safe levels always succeed, +5 is the maximum', () => {
    const e = { item: 'worn_longsword', count: 1 };
    const rng = new Rng(9);
    for (let i = 0; i < 3; i++) expect(forge(e, rng)).toBe(true);
    let tries = 0;
    while ((e as { plus?: number }).plus! < 5 && tries++ < 200) forge(e, rng);
    expect((e as { plus?: number }).plus).toBe(5);
    expect(forge(e, rng)).toBe(false);
  });
  it('prices: charisma discount capped at 20 %, selling 40 %', () => {
    expect(charismaDiscount(8)).toBe(0);
    expect(charismaDiscount(15)).toBe(5);
    expect(charismaDiscount(40)).toBe(20);
    expect(buyPrice(100, { cha: 15 })).toBe(95);
    expect(buyPrice(100, { cha: 10, town: 1.2, swing: 0.9 })).toBe(108);
    expect(sellPrice(content.items.worn_longsword)).toBe(12);
    expect(sellPrice(content.items.worn_longsword, { item: 'worn_longsword', count: 1, plus: 5 })).toBe(18);
    expect(sellPrice(content.items.company_contract)).toBe(0);
  });
});
