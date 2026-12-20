import { describe, expect, it } from 'vitest';
import { content, newSession } from './helpers.ts';
import { dangerWindow, resolveCombat } from '../src/engine/encounter.ts';
import { Rng } from '../src/engine/rng.ts';

describe('random encounters', () => {
  const noStrong = { ...content, config: { ...content.config, earlyDangerChance: 0 } };

  it('draws enemies of the region inside the danger window of the stage', () => {
    const s = newSession(7);
    for (const stage of [1, 3, 6]) {
      s.run.stage = stage;
      const [lo, hi] = dangerWindow(noStrong, stage);
      for (let i = 0; i < 40; i++) {
        const spec = resolveCombat(noStrong, s.run, new Rng(i + stage * 100), { encounter: {} });
        expect(spec.enemies).toHaveLength(1);
        const def = content.enemies[spec.enemies[0]];
        expect(def.boss).toBeUndefined();
        expect(def.regions.includes('fennmoor') || def.regions.includes('any')).toBe(true);
        expect(def.tier).toBeGreaterThanOrEqual(lo);
        expect(def.tier).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('filters by family and keeps fixed enemies unchanged', () => {
    const s = newSession(8);
    s.run.stage = 3;
    for (let i = 0; i < 20; i++) {
      const spec = resolveCombat(noStrong, s.run, new Rng(i), { encounter: { family: ['undead'] } });
      expect(content.enemies[spec.enemies[0]].family).toBe('undead');
    }
    expect(resolveCombat(noStrong, s.run, new Rng(1), { enemies: ['moor_rat'] }).enemies).toEqual(['moor_rat']);
  });

  it('falls back to the nearest tier when the window is empty', () => {
    const s = newSession(9);
    s.run.stage = 7;
    const spec = resolveCombat(noStrong, s.run, new Rng(3), { encounter: { family: ['beast'] } });
    // no beast of tier 8-10 in the Fennmoor: the strongest beast below the window
    expect(content.enemies[spec.enemies[0]].tier).toBe(5);
  });

  it('sometimes sends an early strong enemy that can be fled from', () => {
    const always = { ...content, config: { ...content.config, earlyDangerChance: 100 } };
    const s = newSession(10);
    s.run.stage = 1;
    const spec = resolveCombat(always, s.run, new Rng(5), { encounter: { count: [2, 3] }, canFlee: false });
    expect(spec.strong).toBe(true);
    expect(spec.canFlee).toBe(true);
    expect(spec.enemies).toHaveLength(1);
    expect(content.enemies[spec.enemies[0]].tier).toBeGreaterThanOrEqual(dangerWindow(content, 1)[0] + 3);
  });

  it('the session resolves encounters when a combat option is chosen', () => {
    const s = newSession(11);
    s.run.current = 'test_ambush';
    const c = s.c as typeof content;
    c.events.test_ambush = {
      id: 'test_ambush', kind: 'side', title: 'Test', text: 'x',
      options: [{ text: 'Kämpfen.', result: { effects: [{ combat: { encounter: { count: [2, 2] } } }] } }],
    };
    const r = s.choose(0);
    expect(r.combat?.enemies?.length).toBe(2);
    expect(s.run.combat?.spec.enemies.length).toBe(2);
    delete c.events.test_ambush;
  });
});
