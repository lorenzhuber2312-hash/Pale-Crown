import { describe, expect, it } from 'vitest';
import { content, newSession } from './helpers.ts';
import { checkChance, effectiveStats, xpForNextLevel } from '../src/engine/stats.ts';
import { parseSave, serializeSave, newMeta, SaveError, addToHallOfFame } from '../src/engine/save.ts';
import { Rng } from '../src/engine/rng.ts';

describe('formulas', () => {
  it('check chance is linear and clamped', () => {
    expect(checkChance(10, 10)).toBe(50);
    expect(checkChance(12, 10)).toBe(60);
    expect(checkChance(0, 25)).toBe(5);
    expect(checkChance(40, 5)).toBe(95);
  });
  it('xp curve grows', () => {
    expect(xpForNextLevel(1)).toBe(40);
    expect(xpForNextLevel(4)).toBe(320);
  });
  it('rng chance matches the shown percentage', () => {
    const rng = new Rng(1);
    let hits = 0;
    for (let i = 0; i < 20000; i++) if (rng.chance(30)) hits++;
    expect(hits / 20000).toBeGreaterThan(0.28);
    expect(hits / 20000).toBeLessThan(0.32);
  });
});

describe('run and events', () => {
  it('creates a hero with class start items equipped', () => {
    const s = newSession();
    expect(s.run.hero.equipment.weapon?.item).toBe('yew_bow');
    expect(s.run.hero.bag.map((e) => e.item)).toContain('stag_horn');
    expect(s.run.hero.hp).toBe(28);
  });

  it('starts with stage 1 of the chosen story', () => {
    const s = newSession();
    const ev = s.ensureEvent();
    expect(ev.kind).toBe('stage');
    expect(ev.stage).toBe(1);
  });

  it('hides item options without the item and shows them with it', () => {
    const ranger = newSession(1, 'ranger');
    ranger.ensureEvent();
    expect(ranger.options().some((o) => o.text.includes('Jagdhorn'))).toBe(true);
    const mage = newSession(1, 'mage');
    mage.ensureEvent();
    expect(mage.options().some((o) => o.text.includes('Jagdhorn'))).toBe(false);
  });

  it('shows a chance for risky options', () => {
    const s = newSession();
    s.ensureEvent();
    const risky = s.options().find((o) => o.chance !== undefined)!;
    expect(risky.chance).toBe(checkChance(effectiveStats(content, s.run.hero).dex, 8));
    expect(effectiveStats(content, s.run.hero).dex).toBe(s.run.hero.baseStats.dex + 2); // jerkin + knife
  });

  it('advances the stage and then draws side events without short repeats', () => {
    const s = newSession(7);
    s.ensureEvent();
    const last = s.options().at(-1)!;
    s.choose(last.index);
    s.continueAfterOutcome();
    expect(s.run.stage).toBe(1);
    expect(s.run.stageTarget).toBeGreaterThanOrEqual(content.config.eventsBetweenStages[0]);
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      const ev = s.ensureEvent();
      seen.push(ev.id);
      const free = s.options().filter((o) => o.enabled).at(-1)!;
      const r = s.choose(free.index);
      if (r.combat) s.endCombat('win');
      s.continueAfterOutcome();
      if (s.run.ended) break;
    }
    const sides = seen.filter((id) => content.events[id].kind === 'side');
    expect(new Set(sides).size).toBe(sides.length);
    expect(s.run.eventCount).toBeGreaterThan(1);
  });

  it('is deterministic for the same seed', () => {
    const play = (seed: number) => {
      const s = newSession(seed);
      const ids: string[] = [];
      for (let i = 0; i < 8; i++) {
        ids.push(s.ensureEvent().id);
        const o = s.options().filter((v) => v.enabled)[0];
        const r = s.choose(o.index);
        if (r.combat) s.endCombat('win');
        s.continueAfterOutcome();
        if (s.run.ended) break;
      }
      return ids.join(',') + '|' + s.run.hero.hp + '|' + s.run.score;
    };
    expect(play(99)).toBe(play(99));
  });

  it('time advances one quarter per event and gives day points', () => {
    const s = newSession(3);
    for (let i = 0; i < 4; i++) {
      s.ensureEvent();
      const o = s.options().filter((v) => v.enabled).at(-1)!;
      const r = s.choose(o.index);
      if (r.combat) s.endCombat('win');
      s.continueAfterOutcome();
    }
    expect(s.run.day).toBe(2);
  });
});

describe('save files', () => {
  it('round-trips run and meta', () => {
    const s = newSession();
    s.ensureEvent();
    const meta = newMeta();
    const text = serializeSave(s.run, meta);
    const back = parseSave(text);
    expect(back.run).toEqual(s.run);
    expect(back.meta.settings).toEqual(meta.settings);
  });

  it('rejects damaged files', () => {
    const text = serializeSave(newSession().run, newMeta()).replace('"gold": 15', '"gold": 9999');
    expect(() => parseSave(text)).toThrow(SaveError);
    expect(() => parseSave('nonsense')).toThrow(SaveError);
  });

  it('keeps the best 10 in the hall of fame', () => {
    const meta = newMeta();
    for (let i = 0; i < 15; i++) addToHallOfFame(meta, { heroId: 'x', name: 'N', classId: 'mage', gender: 'f', level: 1, score: i * 10, cause: '', victory: false, story: 'weidenmutter', date: '' });
    expect(meta.hallOfFame).toHaveLength(10);
    expect(meta.hallOfFame[0].score).toBe(140);
  });
});
