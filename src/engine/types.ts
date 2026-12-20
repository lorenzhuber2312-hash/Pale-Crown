// Content and state types. Content is authored in data/*.yaml and loaded into `Content`.

export const STAT_KEYS = ['str', 'dex', 'man', 'int', 'wis', 'cha'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'cursed'] as const;
export type Rarity = (typeof RARITIES)[number];

export const TIMES = ['morning', 'day', 'evening', 'night'] as const;
export type TimeOfDay = (typeof TIMES)[number];

export const WEATHERS = ['clear', 'rain', 'fog', 'storm', 'snow', 'ash'] as const;
export type Weather = (typeof WEATHERS)[number];

export const SLOTS = ['weapon', 'offhand', 'armor', 'trinket', 'head', 'trinket2', 'cloak', 'belt'] as const;
export type Slot = (typeof SLOTS)[number];
export const START_SLOTS: Slot[] = ['weapon', 'offhand', 'armor', 'trinket'];

export const DEFENSE_KINDS = ['tap', 'swipe', 'hold', 'sequence'] as const;
export type DefenseKind = (typeof DEFENSE_KINDS)[number];

export const STRAND_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type StrandDifficulty = (typeof STRAND_DIFFICULTIES)[number];

// ---------- Conditions ----------

/** All listed fields must hold. Used for events (`when`) and options (`when`, hidden if false). */
export interface Condition {
  region?: string | string[];
  regionTag?: string;
  story?: string | string[];
  minStage?: number;
  maxStage?: number;
  minLevel?: number;
  maxLevel?: number;
  flags?: string[];
  notFlags?: string[];
  anyFlags?: string[];
  items?: string[];
  notItems?: string[];
  class?: string[];
  time?: TimeOfDay[];
  weather?: Weather[];
  /** companion id, 'any' or 'none' */
  companion?: string;
  stats?: Partial<Stats>;
  minGold?: number;
}

/** Shown but disabled when unmet; the UI names the requirement. */
export interface Requirement {
  stats?: Partial<Stats>;
  gold?: number;
  mana?: number;
}

export interface Check {
  stat: StatKey;
  difficulty: number;
  /** flat bonus to the stat value when the hero owns the item */
  itemBonus?: Record<string, number>;
}

// ---------- Effects ----------

/** Random enemies of the current region, drawn from the danger window of the current stage. */
export interface EncounterSpec {
  /** number of enemies [min, max], default [1, 1] */
  count?: [number, number];
  /** only enemies of these families (beast, human, undead, spirit, grey) */
  family?: string[];
  /** only these enemies (the danger window still applies if possible) */
  pool?: string[];
  /** shift of the danger window, e.g. -1 for a weak, +2 for a strong encounter */
  danger?: number;
}

export interface CombatSpec {
  /** fixed enemies; the engine fills this in for `encounter` */
  enemies?: string[];
  encounter?: EncounterSpec;
  /** set by the engine: an early, clearly stronger enemy (shown with a warning) */
  strong?: boolean;
  /** shown after a win, before the next event */
  win?: Outcome;
  flee?: Outcome;
  canFlee?: boolean;
}

export interface ChainSpec {
  event: string;
  /** number of events until it fires: [min, max] */
  after: [number, number];
}

export type Effect =
  | { hp: number }
  | { mana: number }
  | { gold: number }
  | { xp: number }
  | { item: string; count?: number }
  | { removeItem: string; count?: number }
  | { flag: string }
  | { clearFlag: string }
  | { combat: CombatSpec }
  | { companion: string }
  | { removeCompanion: true }
  | { travel: string }
  | { time: number }
  | { rest: true }
  | { journal: string }
  | { chain: ChainSpec }
  | { unlockSlot: Slot }
  | { bagSlots: number }
  | { score: number; reason: string }
  | { achievement: string }
  | { learnSkill: string }
  | { shop: string }
  | { forge: true }
  /** lifts the curse lock from equipped cursed items */
  | { purify: true }
  | { secret: string }
  | { strandFail: true }
  | { hold: true }
  | { endRun: string };

export interface Outcome {
  text?: string;
  effects?: Effect[];
  /** continue immediately with this event (usually a sub event) */
  next?: string;
}

export interface Option {
  text: string;
  when?: Condition;
  requires?: Requirement;
  cost?: { gold?: number; mana?: number; item?: string };
  check?: Check;
  /** without check */
  result?: Outcome;
  success?: Outcome;
  failure?: Outcome;
}

export type EventKind = 'side' | 'stage' | 'strand' | 'sub' | 'fallback';

export interface SceneSpec {
  scene: string;
  motifs?: string[];
}

export interface GameEvent {
  id: string;
  kind: EventKind;
  title: string;
  image?: SceneSpec;
  when?: Condition;
  weight?: number;
  once?: boolean;
  /** min number of events before it may repeat (side events) */
  cooldown?: number;
  text: string;
  options: Option[];
  /** set by loader for stage events */
  story?: string;
  stage?: number;
  /** set by loader for strand events */
  strand?: string;
  step?: number;
  /** source file, for validator messages */
  file?: string;
}

// ---------- Tables ----------

export interface ClassDef {
  id: string;
  name: { m: string; f: string };
  description: string;
  stats: Stats;
  hp: { base: number; perLevel: number };
  startItems: string[];
  startSkills: string[];
  /** skill id -> level it is learned at */
  levelSkills?: Record<string, number>;
}

export interface ItemDef {
  id: string;
  name: string;
  description: string;
  rarity: Rarity;
  slot?: Slot;
  /** story item: cannot be sold, opens options */
  story?: boolean;
  consumable?: boolean;
  price?: number;
  category?: string;
  stats?: Partial<Stats>;
  hp?: number;
  maxMana?: number;
  armor?: number;
  damage?: [number, number];
  /** stat used for weapon damage */
  scaling?: StatKey;
  weaponType?: string;
  /** wand: exactly one spell */
  spell?: string;
  /** defense window bonus in percent */
  defenseWindow?: number;
  /** legendary auto-defense charges per fight */
  guardCharges?: number;
  /** consumable effects */
  use?: Effect[];
  /** sprite layer id for the battle sprite */
  sprite?: string;
}

export interface SkillDef {
  id: string;
  name: string;
  description: string;
  mana: number;
  element?: string;
  /** damage = base + stat * factor */
  power?: { base: number; stat: StatKey; factor: number };
  heal?: { base: number; stat: StatKey; factor: number };
  target: 'enemy' | 'self' | 'allEnemies';
  status?: string;
  anim?: string;
}

export interface DefenseSpec {
  kind: DefenseKind;
  /** ms from cue to impact (tap/hold) or between sequence beats */
  timing?: number;
  /** for swipe: possible directions */
  directions?: ('left' | 'right' | 'up' | 'down')[];
  /** for sequence: number of beats */
  beats?: number;
  /** perfect defense reward */
  perfect?: 'counter' | 'mana';
}

export interface EnemyAttack {
  id: string;
  name: string;
  power: number;
  defense: DefenseSpec;
  anim?: string;
  weight?: number;
  element?: string;
}

export interface LootEntry {
  item?: string;
  gold?: [number, number];
  /** 0..100 */
  chance: number;
}

export interface EnemyDef {
  id: string;
  name: string;
  description: string;
  tier: number;
  rarity: Exclude<Rarity, 'cursed'>;
  regions: string[];
  hp: number;
  armor: number;
  evasion?: number;
  xp: number;
  weaknesses?: string[];
  resistances?: string[];
  attacks: EnemyAttack[];
  loot: LootEntry[];
  boss?: 'mini' | 'final';
  /** beast, human, undead, spirit, grey – for encounter filters */
  family?: string;
  sprite?: string;
}

export interface RegionDef {
  id: string;
  name: string;
  description: string;
  weather: Partial<Record<Weather, number>>;
  town?: string;
  tags?: string[];
  scene: string;
}

export interface StoryDef {
  id: string;
  title: string;
  teaser: string;
  startRegion: string;
  /** time of day at the start: morning, day, evening or night */
  startTime?: TimeOfDay;
  route: string[];
  intro: { text: string; byClass: Record<string, string> };
  /** stage events are loaded from `stages`; index 1..n */
  stageCount: number;
  boss: string;
  endings: { id: string; title: string; text: string }[];
}

export interface StrandDef {
  id: string;
  title: string;
  difficulty: StrandDifficulty;
  regions: string[];
  window: [number, number];
  /** event ids in order */
  steps: string[];
}

export interface CompanionDef {
  id: string;
  name: string;
  description: string;
  hp: number;
  attack: [number, number];
  skill?: string;
}

export interface HeroDef {
  id: string;
  name: string;
  gender: 'm' | 'f';
  /** layer choices for portrait and battle sprite, see tools/gen-sprites.ts */
  look: Record<string, string>;
}

export interface GameConfig {
  eventsBetweenStages: [number, number];
  sideStrandsPerRun: [number, number];
  strandMix: Record<StrandDifficulty, number>;
  recentBlock: number;
  bagSlots: number;
  pointsPerLevel: number;
  startFreePoints: number;
  maxLevel: number;
  statCap: number;
  weatherChangeEvery: [number, number];
  earlyDangerChance: number;
  /** danger (tier) window of random encounters by completed stages: index 0 = before stage 1 */
  dangerByStage: [number, number][];
}

export interface Content {
  config: GameConfig;
  strings: Record<string, string>;
  classes: Record<string, ClassDef>;
  items: Record<string, ItemDef>;
  skills: Record<string, SkillDef>;
  enemies: Record<string, EnemyDef>;
  regions: Record<string, RegionDef>;
  stories: Record<string, StoryDef>;
  strands: Record<string, StrandDef>;
  companions: Record<string, CompanionDef>;
  heroes: Record<string, HeroDef>;
  events: Record<string, GameEvent>;
  music: Record<string, SongDef>;
}

export const WAVES = ['pulse12', 'pulse25', 'pulse50', 'triangle', 'noise'] as const;
export type Wave = (typeof WAVES)[number];

/**
 * A chiptune song. Each channel plays a string of space-separated steps: a note (C4, F#5), "." rest, "-" hold the
 * previous note, or for noise: k (kick), s (snare), h (hat). "|" is ignored (bar marker). Channels loop independently.
 */
export interface SongDef {
  id: string;
  tempo: number;
  /** steps per beat, default 4 (16th notes) */
  division?: number;
  loop?: boolean;
  channels: { wave: Wave; volume?: number; notes: string }[];
}

// ---------- Run state ----------

/** Structured result of an effect, formatted by the UI. */
export type Change =
  | { type: 'hp'; amount: number }
  | { type: 'mana'; amount: number }
  | { type: 'gold'; amount: number }
  | { type: 'xp'; amount: number }
  | { type: 'levelUp'; level: number }
  | { type: 'item'; item: string; count: number }
  | { type: 'removeItem'; item: string; count: number }
  | { type: 'companion'; id: string }
  | { type: 'companionLeft'; id: string }
  | { type: 'travel'; region: string }
  | { type: 'rest' }
  | { type: 'journal'; text: string }
  | { type: 'slot'; slot: Slot }
  | { type: 'bag'; amount: number }
  | { type: 'score'; amount: number; reason: string }
  | { type: 'achievement'; id: string }
  | { type: 'skill'; id: string }
  | { type: 'secret'; id: string }
  | { type: 'shop'; id: string }
  | { type: 'forge' }
  | { type: 'purify'; count: number }
  | { type: 'combat' }
  | { type: 'death' };

export interface PendingOutcome {
  title: string;
  text?: string;
  changes: Change[];
  success?: boolean;
  chance?: number;
  next?: string;
  hold: boolean;
  strandFail: boolean;
}


export interface InventoryEntry {
  item: string;
  count: number;
  /** forge level 0..5 */
  plus?: number;
  /** cursed item whose curse was lifted: can be taken off */
  purified?: boolean;
}

export interface HeroState {
  heroId: string;
  name: string;
  gender: 'm' | 'f';
  classId: string;
  level: number;
  xp: number;
  baseStats: Stats;
  unspentPoints: number;
  hp: number;
  mana: number;
  gold: number;
  equipment: Partial<Record<Slot, InventoryEntry>>;
  unlockedSlots: Slot[];
  bag: InventoryEntry[];
  bagSize: number;
  skills: string[];
  companion?: { id: string; hp: number };
}

export interface StrandProgress {
  id: string;
  step: number;
  state: 'active' | 'done' | 'failed';
}

export interface PendingCombat {
  /** resolved: `enemies` is always filled */
  spec: CombatSpec & { enemies: string[] };
  sourceEvent: string;
  /** battle in progress, saved at the start of each player turn */
  battle?: import('./combat/battle.ts').BattleState;
}

export interface JournalEntry {
  day: number;
  text: string;
}

export interface RunState {
  version: number;
  seed: number;
  rng: number;
  startedAt: string;
  hero: HeroState;
  story: string;
  stage: number;
  eventsSinceStage: number;
  stageTarget: number;
  region: string;
  day: number;
  time: number;
  weather: Weather;
  weatherLeft: number;
  flags: string[];
  strands: StrandProgress[];
  /** recently shown event ids, newest last */
  recent: string[];
  seen: Record<string, number>;
  lastSeenAt: Record<string, number>;
  eventCount: number;
  chains: { event: string; at: number }[];
  current?: string;
  /** top-level event of the current card chain (sub events via `next`) */
  currentRoot?: string;
  combat?: PendingCombat;
  /** result of the last choice, shown until the player continues */
  outcome?: PendingOutcome;
  /** hold/strandFail collected over a chain of `next` cards */
  carry?: { hold: boolean; strandFail: boolean };
  journal: JournalEntry[];
  score: number;
  kills: Record<string, number>;
  secrets: string[];
  achievements: string[];
  ended?: { reason: 'death' | 'victory'; cause: string; ending?: string; recorded?: boolean };
}
