// Turn-based battle logic. Pure and seeded: the UI asks for actions and feeds defense results back in.
// Flow per round: player action -> (each living enemy) planEnemyAttack -> UI minigame -> resolveEnemyAttack.
import type { Content, EnemyAttack, EnemyDef, ItemDef, RunState, SkillDef, StatKey } from '../types.ts';
import { Rng } from '../rng.ts';
import { armorReduction, armorValue, critChance, defenseWindowFactor, effectiveStats, equippedItems, maxHp, maxMana, statDamageBonus, type DefenseDifficulty } from '../stats.ts';
import { DAMAGE_TAKEN, planDefense, type DefensePlan, type Direction, type Quality } from './defense.ts';
import { addItem, addScore, gainXp } from '../effects.ts';
import type { Change } from '../types.ts';

export type StatusId = 'stun' | 'slow' | 'blind' | 'poison' | 'strength_up' | 'blessed';

export interface Combatant {
  hp: number;
  maxHp: number;
  status: Partial<Record<StatusId, number>>;
}

export interface EnemyState extends Combatant {
  id: string;
}

export interface BattleState {
  enemies: EnemyState[];
  hero: Combatant;
  round: number;
  guardCharges: number;
  phase: 'player' | 'enemy' | 'won' | 'lost' | 'fled';
  canFlee: boolean;
  /** training fights: no death, no rewards */
  training: boolean;
  rng: number;
}

/** What happened, for animations and the log. */
export type BattleEvent =
  | { type: 'heroAttack'; anim: string; target: number; damage: number; crit: boolean; miss: boolean; element?: string; weak?: boolean; resist?: boolean }
  | { type: 'heroSkill'; skill: string; anim: string; target: number; damage?: number; heal?: number; status?: StatusId; weak?: boolean; resist?: boolean }
  | { type: 'heroItem'; item: string; heal?: number; mana?: number }
  | { type: 'enemyDefeated'; target: number }
  | { type: 'flee'; success: boolean; chance: number }
  | { type: 'enemyHit'; enemy: number; attack: string; qualities: Quality[]; damage: number; guarded: boolean }
  | { type: 'counter'; target: number; damage: number }
  | { type: 'manaGain'; amount: number }
  | { type: 'poison'; target: 'hero' | number; damage: number }
  | { type: 'stunned'; enemy: number }
  | { type: 'heroDefeated' };

export interface EnemyTurnPlan {
  enemy: number;
  attack: EnemyAttack;
  defense: DefensePlan;
}

export interface BattleRewards {
  xp: number;
  gold: number;
  items: string[];
  score: number;
  changes: Change[];
}

const STATUS_TURNS: Record<StatusId, number> = { stun: 1, slow: 2, blind: 2, poison: 3, strength_up: 3, blessed: 3 };
const POISON_DAMAGE = 3;
const WEAK = 1.5;
const RESIST = 0.5;
const CRIT = 1.5;
const COUNTER = 0.5;
const UNARMED: [number, number] = [1, 3];

export function startBattle(c: Content, run: RunState, enemyIds: string[], opts: { canFlee?: boolean; training?: boolean } = {}): BattleState {
  const legendaryCharges = equippedItems(c, run.hero).reduce((n, { def }) => n + (def.guardCharges ?? 0), 0);
  return {
    enemies: enemyIds.map((id) => ({ id, hp: c.enemies[id].hp, maxHp: c.enemies[id].hp, status: {} })),
    hero: { hp: run.hero.hp, maxHp: maxHp(c, run.hero), status: {} },
    round: 1,
    guardCharges: Math.min(2, legendaryCharges),
    phase: 'player',
    canFlee: opts.canFlee ?? !enemyIds.some((id) => c.enemies[id].boss === 'final'),
    training: !!opts.training,
    rng: run.rng ^ 0x5bd1e995,
  };
}

function withRng<T>(b: BattleState, fn: (rng: Rng) => T): T {
  const rng = new Rng(b.rng);
  const out = fn(rng);
  b.rng = rng.state;
  return out;
}

export function heroWeapon(c: Content, run: RunState): ItemDef | undefined {
  const w = run.hero.equipment.weapon;
  return w ? c.items[w.item] : undefined;
}

export function attackAnim(c: Content, run: RunState): string {
  const t = heroWeapon(c, run)?.weaponType;
  return t === 'bow' ? 'shoot' : t === 'wand' ? 'cast' : 'attack';
}

function heroStats(c: Content, run: RunState, b: BattleState) {
  const st = effectiveStats(c, run.hero);
  if (b.hero.status.strength_up) st.str += 3;
  return st;
}

function elementFactor(enemy: EnemyDef, element: string | undefined) {
  if (!element) return { f: 1, weak: false, resist: false };
  if (enemy.weaknesses?.includes(element)) return { f: WEAK, weak: true, resist: false };
  if (enemy.resistances?.includes(element)) return { f: RESIST, weak: false, resist: true };
  return { f: 1, weak: false, resist: false };
}

function reduceByArmor(dmg: number, armor: number): number {
  return Math.max(1, Math.round(dmg * (1 - armorReduction(armor))));
}

/** Basic weapon damage roll against an enemy (before evasion). */
function weaponDamage(c: Content, run: RunState, b: BattleState, rng: Rng, target: EnemyDef, factor = 1) {
  const st = heroStats(c, run, b);
  const w = heroWeapon(c, run);
  const [lo, hi] = w?.damage ?? UNARMED;
  const plus = 1 + 0.1 * (run.hero.equipment.weapon?.plus ?? 0);
  const stat: StatKey = w?.scaling ?? 'str';
  let dmg = (rng.int(lo, hi) * plus + statDamageBonus(st, stat)) * factor;
  const crit = rng.chance(critChance(st.dex));
  if (crit) dmg *= CRIT;
  return { dmg: reduceByArmor(dmg, target.armor), crit };
}

function living(b: BattleState): number[] {
  return b.enemies.map((e, i) => (e.hp > 0 ? i : -1)).filter((i) => i >= 0);
}

function checkWin(b: BattleState, events: BattleEvent[], target: number) {
  if (b.enemies[target].hp <= 0) events.push({ type: 'enemyDefeated', target });
  if (living(b).length === 0) b.phase = 'won';
  else b.phase = 'enemy';
}

export function heroAttack(c: Content, run: RunState, b: BattleState, target: number): BattleEvent[] {
  return withRng(b, (rng) => {
    const events: BattleEvent[] = [];
    const e = b.enemies[target];
    const def = c.enemies[e.id];
    const anim = attackAnim(c, run);
    if (rng.chance(def.evasion ?? 0)) {
      events.push({ type: 'heroAttack', anim, target, damage: 0, crit: false, miss: true });
      b.phase = 'enemy';
      return events;
    }
    const { dmg, crit } = weaponDamage(c, run, b, rng, def);
    e.hp = Math.max(0, e.hp - dmg);
    events.push({ type: 'heroAttack', anim, target, damage: dmg, crit, miss: false });
    checkWin(b, events, target);
    return events;
  });
}

export function usableSkills(c: Content, run: RunState): SkillDef[] {
  const ids = [...run.hero.skills];
  const wand = heroWeapon(c, run)?.spell;
  if (wand && !ids.includes(wand)) ids.push(wand);
  return ids.map((id) => c.skills[id]).filter(Boolean);
}

export function heroSkill(c: Content, run: RunState, b: BattleState, skillId: string, target: number): BattleEvent[] {
  const sk = c.skills[skillId];
  if (!sk || run.hero.mana < sk.mana) throw new Error(`skill ${skillId} not usable`);
  run.hero.mana -= sk.mana;
  return withRng(b, (rng) => {
    const events: BattleEvent[] = [];
    const st = heroStats(c, run, b);
    const anim = sk.anim ?? 'cast';
    const status = sk.status as StatusId | undefined;
    if (sk.heal) {
      const heal = Math.round(sk.heal.base + st[sk.heal.stat] * sk.heal.factor);
      const before = b.hero.hp;
      b.hero.hp = Math.min(b.hero.maxHp, b.hero.hp + heal);
      events.push({ type: 'heroSkill', skill: sk.id, anim, target: -1, heal: b.hero.hp - before });
      b.phase = 'enemy';
      return events;
    }
    if (sk.target === 'self') {
      if (status) b.hero.status[status] = STATUS_TURNS[status] + 1;
      events.push({ type: 'heroSkill', skill: sk.id, anim, target: -1, status });
      b.phase = 'enemy';
      return events;
    }
    const targets = sk.target === 'allEnemies' ? living(b) : [target];
    for (const t of targets) {
      const e = b.enemies[t];
      const def = c.enemies[e.id];
      let damage: number | undefined;
      const el = elementFactor(def, sk.element);
      if (sk.power) {
        let dmg = (sk.power.base + st[sk.power.stat] * sk.power.factor) * el.f;
        if (rng.chance(critChance(st.dex))) dmg *= CRIT;
        damage = sk.element ? Math.max(1, Math.round(dmg)) : reduceByArmor(dmg, def.armor);
        e.hp = Math.max(0, e.hp - damage);
      }
      if (status && e.hp > 0) e.status[status] = STATUS_TURNS[status];
      events.push({ type: 'heroSkill', skill: sk.id, anim, target: t, damage, status, weak: el.weak, resist: el.resist });
      if (e.hp <= 0) events.push({ type: 'enemyDefeated', target: t });
    }
    b.phase = living(b).length === 0 ? 'won' : 'enemy';
    return events;
  });
}

export function usableItems(c: Content, run: RunState): ItemDef[] {
  const seen = new Set<string>();
  return run.hero.bag
    .map((e) => c.items[e.item])
    .filter((it) => it?.consumable && it.use && !seen.has(it.id) && seen.add(it.id));
}

export function heroItem(c: Content, run: RunState, b: BattleState, itemId: string): BattleEvent[] {
  const entry = run.hero.bag.find((e) => e.item === itemId && e.count > 0);
  const def = c.items[itemId];
  if (!entry || !def?.use) throw new Error(`item ${itemId} not usable`);
  entry.count -= 1;
  run.hero.bag = run.hero.bag.filter((e) => e.count > 0);
  let heal = 0, mana = 0;
  for (const eff of def.use) {
    if ('hp' in eff) {
      const before = b.hero.hp;
      b.hero.hp = Math.min(b.hero.maxHp, b.hero.hp + eff.hp);
      heal += b.hero.hp - before;
    }
    if ('mana' in eff) {
      const before = run.hero.mana;
      run.hero.mana = Math.min(maxMana(c, run.hero), run.hero.mana + eff.mana);
      mana += run.hero.mana - before;
    }
  }
  b.phase = 'enemy';
  return [{ type: 'heroItem', item: itemId, heal, mana }];
}

export function fleeChance(c: Content, run: RunState, b: BattleState): number {
  const st = effectiveStats(c, run.hero);
  const maxTier = Math.max(...living(b).map((i) => c.enemies[b.enemies[i].id].tier));
  return Math.max(10, Math.min(90, 55 + 4 * st.dex - 8 * maxTier));
}

export function heroFlee(c: Content, run: RunState, b: BattleState): BattleEvent[] {
  if (!b.canFlee) throw new Error('cannot flee');
  const chance = fleeChance(c, run, b);
  return withRng(b, (rng) => {
    const success = rng.chance(chance);
    b.phase = success ? 'fled' : 'enemy';
    return [{ type: 'flee', success, chance }];
  });
}

/** Start of the enemy phase: poison ticks, then the list of attacks to defend against (stunned enemies skip). */
export function enemyPhase(c: Content, run: RunState, b: BattleState, difficulty: DefenseDifficulty): { events: BattleEvent[]; plans: EnemyTurnPlan[] } {
  return withRng(b, (rng) => {
    const events: BattleEvent[] = [];
    const plans: EnemyTurnPlan[] = [];
    for (const i of living(b)) {
      const e = b.enemies[i];
      if (e.status.poison) {
        const dmg = Math.min(e.hp, POISON_DAMAGE);
        e.hp -= dmg;
        events.push({ type: 'poison', target: i, damage: dmg });
        if (e.hp <= 0) {
          events.push({ type: 'enemyDefeated', target: i });
          continue;
        }
      }
      if (e.status.stun) {
        events.push({ type: 'stunned', enemy: i });
        continue;
      }
      const def = c.enemies[e.id];
      const attack = rng.weighted(def.attacks, (a) => a.weight ?? 3)!;
      const st = effectiveStats(c, run.hero);
      const itemBonus = equippedItems(c, run.hero).reduce((n, { def: it }) => n + (it.defenseWindow ?? 0), 0) + (b.hero.status.blessed ? 20 : 0) + (e.status.blind ? 25 : 0);
      const factor = defenseWindowFactor(difficulty, st.dex, itemBonus);
      const slow = e.status.slow ? 1.25 : 1;
      plans.push({ enemy: i, attack, defense: planDefense(attack.defense, factor, (dirs) => rng.pick(dirs), slow) });
    }
    if (living(b).length === 0) b.phase = 'won';
    return { events, plans };
  });
}

/** Applies one enemy attack after the minigame. */
export function resolveEnemyAttack(c: Content, run: RunState, b: BattleState, plan: EnemyTurnPlan, qualities: Quality[]): BattleEvent[] {
  return withRng(b, (rng) => {
    const events: BattleEvent[] = [];
    let guarded = false;
    const q = qualities.map((x) => {
      if (x === 'miss' && b.guardCharges > 0) {
        b.guardCharges -= 1;
        guarded = true;
        return 'good' as Quality;
      }
      return x;
    });
    const perBeat = plan.attack.power;
    const armor = armorValue(c, run.hero);
    let damage = 0;
    for (const qq of q) {
      const raw = perBeat * DAMAGE_TAKEN[qq];
      if (raw > 0) damage += reduceByArmor(raw, armor);
    }
    b.hero.hp = Math.max(0, b.hero.hp - damage);
    events.push({ type: 'enemyHit', enemy: plan.enemy, attack: plan.attack.id, qualities: q, damage, guarded });
    if (b.hero.hp <= 0) {
      if (b.training) b.hero.hp = 1;
      else {
        b.phase = 'lost';
        events.push({ type: 'heroDefeated' });
        return events;
      }
    }
    const allPerfect = q.every((x) => x === 'perfect');
    if (allPerfect) {
      if ((plan.attack.defense.perfect ?? 'counter') === 'mana') {
        const before = run.hero.mana;
        run.hero.mana = Math.min(maxMana(c, run.hero), run.hero.mana + 1);
        events.push({ type: 'manaGain', amount: run.hero.mana - before });
      } else {
        const e = b.enemies[plan.enemy];
        const { dmg } = weaponDamage(c, run, b, rng, c.enemies[e.id], COUNTER);
        e.hp = Math.max(0, e.hp - dmg);
        events.push({ type: 'counter', target: plan.enemy, damage: dmg });
        if (e.hp <= 0) events.push({ type: 'enemyDefeated', target: plan.enemy });
      }
    }
    if (living(b).length === 0) b.phase = 'won';
    return events;
  });
}

/** End of the round: statuses tick down, hero regains 1 mana. */
export function endRound(c: Content, run: RunState, b: BattleState): BattleEvent[] {
  const events: BattleEvent[] = [];
  const tick = (s: Combatant['status']) => {
    for (const k of Object.keys(s) as StatusId[]) {
      s[k] = (s[k] ?? 0) - 1;
      if ((s[k] ?? 0) <= 0) delete s[k];
    }
  };
  b.enemies.forEach((e) => tick(e.status));
  tick(b.hero.status);
  const before = run.hero.mana;
  run.hero.mana = Math.min(maxMana(c, run.hero), run.hero.mana + 1);
  if (run.hero.mana > before) events.push({ type: 'manaGain', amount: run.hero.mana - before });
  b.round += 1;
  if (b.phase === 'enemy') b.phase = 'player';
  return events;
}

// ---------- rewards ----------

export const RARITY_SCORE: Record<string, number> = { common: 1, uncommon: 1.5, rare: 2, epic: 3, legendary: 5 };
export const MINI_BOSS_POINTS = 500;
export const FINAL_BOSS_POINTS = 3000;

/** Points for a kill: 5 × tier² × rarity × repetition × level distance. */
export function killScore(def: EnemyDef, priorKills: number, heroLevel: number): number {
  if (def.boss === 'final') return priorKills ? 0 : FINAL_BOSS_POINTS;
  if (def.boss === 'mini') return priorKills ? 0 : MINI_BOSS_POINTS;
  const repetition = [1, 0.5, 0.25][priorKills] ?? 0.1;
  const enemyLevel = def.tier * 2;
  const gap = heroLevel - enemyLevel;
  const distance = gap >= 6 ? 0.1 : gap >= 3 ? 0.5 : 1;
  return Math.round(5 * def.tier * def.tier * (RARITY_SCORE[def.rarity] ?? 1) * repetition * distance);
}

/** Writes the battle outcome back into the run: hp, xp, loot, kills, score. */
export function applyBattleResult(c: Content, run: RunState, b: BattleState): BattleRewards {
  const rewards: BattleRewards = { xp: 0, gold: 0, items: [], score: 0, changes: [] };
  if (b.training) return rewards;
  run.hero.hp = b.hero.hp;
  if (b.phase !== 'won') return rewards;
  withRng(b, (rng) => {
    for (const e of b.enemies) {
      const def = c.enemies[e.id];
      const prior = run.kills[e.id] ?? 0;
      rewards.score += killScore(def, prior, run.hero.level);
      run.kills[e.id] = prior + 1;
      rewards.xp += def.xp;
      for (const l of def.loot) {
        if (!rng.chance(l.chance)) continue;
        if (l.gold) rewards.gold += rng.int(l.gold[0], l.gold[1]);
        if (l.item) rewards.items.push(l.item);
      }
    }
  });
  if (rewards.gold) {
    run.hero.gold += rewards.gold;
    rewards.changes.push({ type: 'gold', amount: rewards.gold });
  }
  for (const it of rewards.items) {
    addItem(c, run, it, 1);
    rewards.changes.push({ type: 'item', item: it, count: 1 });
  }
  gainXp(c, run, rewards.xp, rewards.changes);
  addScore(run, rewards.score, 'kill', rewards.changes);
  run.rng = new Rng(run.rng ^ b.rng).state;
  return rewards;
}

export type { Quality, Direction };
