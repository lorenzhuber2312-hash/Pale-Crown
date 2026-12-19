import { describe, expect, it } from 'vitest';
import { content, newSession } from './helpers.ts';
import { judgeDefense, planDefense } from '../src/engine/combat/defense.ts';
import { applyBattleResult, enemyPhase, endRound, heroAttack, killScore, resolveEnemyAttack, startBattle } from '../src/engine/combat/battle.ts';

const pickLeft = () => 'left' as const;

describe('defense judging', () => {
  const tap = planDefense({ kind: 'tap', timing: 800 }, 1, pickLeft);
  it('grades taps by distance to impact', () => {
    expect(judgeDefense(tap, [{ type: 'tap', t: 800 }])).toEqual(['perfect']);
    expect(judgeDefense(tap, [{ type: 'tap', t: 840 }])).toEqual(['perfect']);
    expect(judgeDefense(tap, [{ type: 'tap', t: 700 }])).toEqual(['good']);
    expect(judgeDefense(tap, [{ type: 'tap', t: 600 }])).toEqual(['miss']);
    expect(judgeDefense(tap, [])).toEqual(['miss']);
  });
  it('counts only the first tap (no spamming)', () => {
    expect(judgeDefense(tap, [{ type: 'tap', t: 600 }, { type: 'tap', t: 800 }])).toEqual(['miss']);
  });
  it('larger window factor makes it easier', () => {
    const easy = planDefense({ kind: 'tap', timing: 800 }, 2, pickLeft);
    expect(judgeDefense(easy, [{ type: 'tap', t: 600 }])).toEqual(['good']);
  });
  it('swipe needs the right direction', () => {
    const sw = planDefense({ kind: 'swipe', timing: 700, directions: ['left'] }, 1, pickLeft);
    expect(judgeDefense(sw, [{ type: 'swipe', t: 700, dir: 'left' }])).toEqual(['perfect']);
    expect(judgeDefense(sw, [{ type: 'swipe', t: 700, dir: 'right' }])).toEqual(['miss']);
  });
  it('hold needs press before and release at impact', () => {
    const hold = planDefense({ kind: 'hold', timing: 1400 }, 1, pickLeft);
    expect(judgeDefense(hold, [{ type: 'press', t: 300 }, { type: 'release', t: 1410 }])).toEqual(['perfect']);
    expect(judgeDefense(hold, [{ type: 'press', t: 300 }, { type: 'release', t: 900 }])).toEqual(['miss']);
    expect(judgeDefense(hold, [{ type: 'release', t: 1400 }])).toEqual(['miss']);
  });
  it('sequence grades every beat', () => {
    const seq = planDefense({ kind: 'sequence', beats: 3, timing: 300 }, 1, pickLeft);
    const [a, b, c] = seq.impacts;
    expect(judgeDefense(seq, [{ type: 'tap', t: a }, { type: 'tap', t: b + 100 }])).toEqual(['perfect', 'good', 'miss']);
    expect(c).toBe(a + 600);
  });
});

describe('battle', () => {
  it('runs a full fight to a result with loot, xp and score', () => {
    const s = newSession(5, 'mercenary');
    const run = s.run;
    const b = startBattle(content, run, ['moor_rat']);
    let guard = 0;
    while ((b.phase === 'player' || b.phase === 'enemy') && guard++ < 50) {
      heroAttack(content, run, b, 0);
      if (b.phase !== 'enemy') break;
      const { plans } = enemyPhase(content, run, b, 'normal');
      for (const p of plans) resolveEnemyAttack(content, run, b, p, p.defense.impacts.map(() => 'good'));
      endRound(content, run, b);
    }
    expect(b.phase).toBe('won');
    const xpBefore = run.hero.xp;
    const r = applyBattleResult(content, run, b);
    expect(r.xp).toBe(content.enemies.moor_rat.xp);
    expect(run.hero.xp).toBe(xpBefore + r.xp);
    expect(run.kills.moor_rat).toBe(1);
    expect(r.score).toBe(5);
  });

  it('perfect defense takes no damage and counters', () => {
    const s = newSession(5, 'mercenary');
    const b = startBattle(content, s.run, ['grey_one']);
    b.phase = 'enemy';
    const { plans } = enemyPhase(content, s.run, b, 'normal');
    const hp = b.hero.hp;
    const ev = resolveEnemyAttack(content, s.run, b, plans[0], plans[0].defense.impacts.map(() => 'perfect'));
    expect(b.hero.hp).toBe(hp);
    expect(ev.some((e) => e.type === 'counter' || e.type === 'manaGain')).toBe(true);
  });

  it('missing a defense hurts more than a good one', () => {
    const hit = (q: 'miss' | 'good') => {
      const s = newSession(5, 'mage');
      const b = startBattle(content, s.run, ['grey_one']);
      const { plans } = enemyPhase(content, s.run, b, 'normal');
      resolveEnemyAttack(content, s.run, b, plans[0], plans[0].defense.impacts.map(() => q));
      return b.hero.maxHp - b.hero.hp;
    };
    expect(hit('miss')).toBeGreaterThan(hit('good'));
  });

  it('repeat kills of weak enemies give almost no points', () => {
    const rat = content.enemies.moor_rat;
    expect(killScore(rat, 0, 1)).toBe(5);
    expect(killScore(rat, 3, 1)).toBe(1);
    expect(killScore(content.enemies.grey_one, 0, 10)).toBe(2);
    expect(killScore(content.enemies.willow_mother, 0, 10)).toBe(3000);
  });

  it('training fights never kill', () => {
    const s = newSession(5, 'mage');
    const b = startBattle(content, s.run, ['grey_one'], { training: true });
    b.hero.hp = 1;
    const { plans } = enemyPhase(content, s.run, b, 'normal');
    resolveEnemyAttack(content, s.run, b, plans[0], plans[0].defense.impacts.map(() => 'miss'));
    expect(b.phase).not.toBe('lost');
    expect(b.hero.hp).toBe(1);
  });
});
