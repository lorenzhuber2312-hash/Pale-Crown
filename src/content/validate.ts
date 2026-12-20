// Content checker. Pure: takes a Content object and reports errors (must fix) and warnings (should look at).
import type { Condition, Content, Effect, GameEvent, Option, Outcome } from '../engine/types.ts';
import { DEFENSE_KINDS, RARITIES, SLOTS, STAT_KEYS, STRAND_DIFFICULTIES, TIMES, WAVES, WEATHERS } from '../engine/types.ts';

export interface Finding {
  level: 'error' | 'warning';
  file: string;
  where: string;
  message: string;
}

export const REQUIRED_SONGS = ['travel', 'town', 'battle', 'boss', 'death'];
const NOTE_TOKEN = /^([A-G]#?[0-8]|\.|-)$/;
const NOISE_TOKEN = /^[ksh.-]$/;
export const songTokens = (notes: string) => notes.split(/\s+/).filter((t) => t && t !== '|');
const EVENT_KEYS = ['id', 'kind', 'title', 'image', 'when', 'weight', 'once', 'cooldown', 'text', 'options', 'story', 'stage', 'strand', 'step', 'file'];
const OPTION_KEYS = ['text', 'when', 'requires', 'cost', 'check', 'result', 'success', 'failure'];
const OUTCOME_KEYS = ['text', 'effects', 'next'];
const CONDITION_KEYS = ['region', 'regionTag', 'story', 'minStage', 'maxStage', 'minLevel', 'maxLevel', 'flags', 'notFlags', 'anyFlags', 'items', 'notItems', 'class', 'time', 'weather', 'companion', 'stats', 'minGold'];
const CHECK_KEYS = ['stat', 'difficulty', 'itemBonus'];
const REQUIRE_KEYS = ['stats', 'gold', 'mana'];
const COST_KEYS = ['gold', 'mana', 'item'];
/** effect key -> allowed extra keys */
const EFFECT_KEYS: Record<string, string[]> = {
  hp: [], mana: [], gold: [], xp: [], item: ['count'], removeItem: ['count'], flag: [], clearFlag: [],
  combat: [], companion: [], removeCompanion: [], travel: [], time: [], rest: [], journal: [], chain: [],
  unlockSlot: [], bagSlots: [], score: ['reason'], achievement: [], learnSkill: [], shop: [], forge: [], purify: [],
  secret: [], strandFail: [], hold: [], endRun: [],
};
const ENEMY_FAMILIES = ['beast', 'human', 'undead', 'spirit', 'grey'];
const CONFIG_KEYS = ['eventsBetweenStages', 'sideStrandsPerRun', 'strandMix', 'recentBlock', 'bagSlots', 'pointsPerLevel', 'startFreePoints', 'maxLevel', 'statCap', 'weatherChangeEvery', 'earlyDangerChance', 'dangerByStage'];
/** highest stat value a hero can plausibly reach (cap + gear) */
const MAX_REACHABLE_STAT = 45;

/** spriteParts: keys of assets/sprites/manifest.json `parts` (e.g. "weapon:spear:m"); checks item sprites when given. */
/** spriteParts: manifest part keys (slot:sprite:m); enemySprites: manifest enemy keys – both optional (tests skip them). */
export function validateContent(c: Content, spriteParts?: Iterable<string>, enemySprites?: Iterable<string>): Finding[] {
  const parts = spriteParts ? new Set(spriteParts) : null;
  const out: Finding[] = [];
  const err = (file: string, where: string, message: string) => out.push({ level: 'error', file, where, message });
  const warn = (file: string, where: string, message: string) => out.push({ level: 'warning', file, where, message });

  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  /** same as isObj but without narrowing (keeps the declared type) */
  const isPlain = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v);
  const unknownKeys = (obj: unknown, allowed: string[], file: string, where: string) => {
    if (!isObj(obj)) return;
    for (const k of Object.keys(obj)) if (!allowed.includes(k)) err(file, where, `unbekannter Schlüssel "${k}" (Tippfehler?)`);
  };
  const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const isRange = (v: unknown) => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]) && v[0] <= v[1];

  // ---------- config ----------
  if (c.config) {
    unknownKeys(c.config, CONFIG_KEYS, 'config.yaml', 'config');
    for (const k of CONFIG_KEYS) if ((c.config as unknown as Record<string, unknown>)[k] === undefined) err('config.yaml', 'config', `"${k}" fehlt`);
    for (const k of ['eventsBetweenStages', 'sideStrandsPerRun', 'weatherChangeEvery'] as const) {
      if (c.config[k] !== undefined && !isRange(c.config[k])) err('config.yaml', k, 'muss [min, max] mit min ≤ max sein');
    }
  }

  // ---------- flags: collect setters ----------
  const flagsSet = new Set<string>();
  const flagsRead = new Set<string>();
  const nextTargets = new Set<string>();
  const chainTargets = new Set<string>();
  const forEachOutcome = (ev: GameEvent, fn: (o: Outcome, where: string) => void) => {
    ev.options?.forEach((opt, i) => {
      for (const key of ['result', 'success', 'failure'] as const) {
        const o = opt?.[key];
        if (o) {
          fn(o, `Option ${i + 1} → ${key}`);
          for (const e of o.effects ?? []) {
            if (isObj(e) && 'combat' in e && isObj(e.combat)) {
              const cs = e.combat as { win?: Outcome; flee?: Outcome };
              if (cs.win) fn(cs.win, `Option ${i + 1} → ${key} → Kampf gewonnen`);
              if (cs.flee) fn(cs.flee, `Option ${i + 1} → ${key} → Flucht`);
            }
          }
        }
      }
    });
  };
  const allEffects = (effects: Effect[] | undefined) => effects ?? [];
  for (const ev of Object.values(c.events)) {
    forEachOutcome(ev, (o) => {
      for (const e of allEffects(o.effects)) {
        if (isObj(e) && 'flag' in e) flagsSet.add(String(e.flag));
        if (isObj(e) && 'chain' in e && isObj(e.chain)) chainTargets.add(String(e.chain.event));
      }
      if (o.next) nextTargets.add(o.next);
    });
  }

  // ---------- condition checks ----------
  const checkCond = (cond: Condition | undefined, file: string, where: string) => {
    if (cond === undefined) return;
    if (!isPlain(cond)) return err(file, where, 'Bedingung muss ein Objekt sein');
    unknownKeys(cond, CONDITION_KEYS, file, where);
    const regions = cond.region === undefined ? [] : Array.isArray(cond.region) ? cond.region : [cond.region];
    for (const r of regions) if (!c.regions[r]) err(file, where, `Region "${r}" existiert nicht`);
    const stories = cond.story === undefined ? [] : Array.isArray(cond.story) ? cond.story : [cond.story];
    for (const s of stories) if (!c.stories[s]) err(file, where, `Story "${s}" existiert nicht`);
    for (const i of [...(cond.items ?? []), ...(cond.notItems ?? [])]) if (!c.items[i]) err(file, where, `Item "${i}" existiert nicht`);
    for (const k of cond.class ?? []) if (!c.classes[k]) err(file, where, `Klasse "${k}" existiert nicht`);
    for (const t of cond.time ?? []) if (!(TIMES as readonly string[]).includes(t)) err(file, where, `Tageszeit "${t}" unbekannt (${TIMES.join(', ')})`);
    for (const w of cond.weather ?? []) if (!(WEATHERS as readonly string[]).includes(w)) err(file, where, `Wetter "${w}" unbekannt (${WEATHERS.join(', ')})`);
    if (cond.time && cond.time.length === 0) err(file, where, 'leere Tageszeit-Liste kann nie zutreffen');
    if (cond.companion && !['any', 'none'].includes(cond.companion) && !c.companions[cond.companion]) err(file, where, `Begleiter "${cond.companion}" existiert nicht`);
    for (const f of [...(cond.flags ?? []), ...(cond.anyFlags ?? [])]) {
      flagsRead.add(f);
      if (!flagsSet.has(f)) err(file, where, `Merker "${f}" wird nirgends gesetzt – Bedingung kann nie erfüllt werden`);
    }
    for (const f of cond.notFlags ?? []) {
      flagsRead.add(f);
      if (!flagsSet.has(f)) warn(file, where, `Merker "${f}" wird nirgends gesetzt – notFlags ist immer erfüllt`);
      if (cond.flags?.includes(f)) err(file, where, `Merker "${f}" steht in flags und notFlags`);
    }
    if (cond.minLevel !== undefined && cond.maxLevel !== undefined && cond.minLevel > cond.maxLevel) err(file, where, 'minLevel > maxLevel');
    if (cond.minStage !== undefined && cond.maxStage !== undefined && cond.minStage > cond.maxStage) err(file, where, 'minStage > maxStage');
    if (c.config && cond.minLevel !== undefined && cond.minLevel > c.config.maxLevel) err(file, where, `minLevel ${cond.minLevel} über Höchststufe`);
    for (const [k, v] of Object.entries(cond.stats ?? {})) {
      if (!(STAT_KEYS as readonly string[]).includes(k)) err(file, where, `Wert "${k}" unbekannt (${STAT_KEYS.join(', ')})`);
      else if ((v ?? 0) > MAX_REACHABLE_STAT) err(file, where, `${k} ≥ ${v} ist praktisch unerreichbar`);
    }
  };

  // ---------- effects ----------
  const checkEffects = (effects: unknown, file: string, where: string, ev?: GameEvent) => {
    if (effects === undefined) return;
    if (!Array.isArray(effects)) return err(file, where, 'effects muss eine Liste sein');
    for (const e of effects) {
      if (!isObj(e)) {
        err(file, where, `Effekt ist kein Objekt: ${JSON.stringify(e)}`);
        continue;
      }
      const main = Object.keys(e).filter((k) => k in EFFECT_KEYS);
      if (main.length !== 1) {
        err(file, where, `Effekt braucht genau einen Typ, gefunden: ${Object.keys(e).join(', ') || 'keinen'}`);
        continue;
      }
      const k = main[0];
      for (const extra of Object.keys(e)) if (extra !== k && !EFFECT_KEYS[k].includes(extra)) err(file, where, `Effekt ${k}: unbekannter Zusatz "${extra}"`);
      const v = e[k];
      const needNum = ['hp', 'mana', 'gold', 'xp', 'time', 'bagSlots', 'score'];
      if (needNum.includes(k) && !isNum(v)) err(file, where, `Effekt ${k} braucht eine Zahl`);
      if ((k === 'item' || k === 'removeItem') && !c.items[String(v)]) err(file, where, `Item "${v}" existiert nicht`);
      if (k === 'companion' && !c.companions[String(v)]) err(file, where, `Begleiter "${v}" existiert nicht`);
      if (k === 'travel' && !c.regions[String(v)]) err(file, where, `Region "${v}" existiert nicht`);
      if (k === 'learnSkill' && !c.skills[String(v)]) err(file, where, `Skill "${v}" existiert nicht`);
      if (k === 'unlockSlot' && !(SLOTS as readonly string[]).includes(String(v))) err(file, where, `Platz "${v}" unbekannt`);
      if (k === 'score' && !e.reason) warn(file, where, 'score ohne reason');
      if (k === 'journal' && (typeof v !== 'string' || !v.trim())) err(file, where, 'leerer Tagebucheintrag');
      if (k === 'chain') {
        if (!isObj(v) || !c.events[String(v.event)]) err(file, where, `Ketten-Ereignis "${isObj(v) ? v.event : v}" existiert nicht`);
        else if (!isRange(v.after)) err(file, where, 'chain.after muss [min, max] sein');
        else if (c.events[String(v.event)].kind === 'stage') err(file, where, 'chain darf nicht auf eine Hauptstory-Etappe zeigen');
      }
      if (k === 'endRun' && ev?.story) {
        const story = c.stories[ev.story];
        if (story && !story.endings?.some((en) => en.id === v)) err(file, where, `Ende "${v}" ist in Story "${story.id}" nicht definiert`);
      }
      if (k === 'combat') {
        if (!isObj(v)) err(file, where, 'combat muss ein Objekt sein');
        else {
          const fixed = Array.isArray(v.enemies) && v.enemies.length > 0;
          if (!fixed && !isObj(v.encounter)) err(file, where, 'combat braucht enemies: [...] oder encounter: {...}');
          if (fixed && v.encounter) err(file, where, 'combat: enemies und encounter schließen sich aus');
          for (const en of fixed ? (v.enemies as unknown[]) : []) if (!c.enemies[String(en)]) err(file, where, `Gegner "${en}" existiert nicht`);
          if (isObj(v.encounter)) {
            const enc = v.encounter;
            unknownKeys(enc, ['count', 'family', 'pool', 'danger'], file, `${where} → encounter`);
            if (enc.count !== undefined && (!isRange(enc.count) || (enc.count as number[])[0] < 1 || (enc.count as number[])[1] > 3)) err(file, where, 'encounter.count muss [min, max] mit 1–3 sein');
            for (const fam of (enc.family as string[] | undefined) ?? []) if (!ENEMY_FAMILIES.includes(fam)) err(file, where, `Gegnerfamilie "${fam}" unbekannt (${ENEMY_FAMILIES.join(', ')})`);
            for (const en of (enc.pool as string[] | undefined) ?? []) if (!c.enemies[en]) err(file, where, `Gegner "${en}" existiert nicht`);
            if (enc.danger !== undefined && !isNum(enc.danger)) err(file, where, 'encounter.danger muss eine Zahl sein');
          }
          unknownKeys(v, ['enemies', 'encounter', 'win', 'flee', 'canFlee'], file, `${where} → combat`);
          if (v.win) checkOutcome(v.win as Outcome, file, `${where} → Kampf gewonnen`, ev);
          if (v.flee) checkOutcome(v.flee as Outcome, file, `${where} → Flucht`, ev);
        }
      }
    }
  };

  const checkOutcome = (o: Outcome | undefined, file: string, where: string, ev?: GameEvent) => {
    if (o === undefined) return;
    if (!isPlain(o)) return err(file, where, 'Ausgang muss ein Objekt sein');
    unknownKeys(o, OUTCOME_KEYS, file, where);
    checkEffects(o.effects, file, where, ev);
    if (o.next !== undefined) {
      const target = c.events[o.next];
      if (!target) err(file, where, `next: Ereignis "${o.next}" existiert nicht`);
      else if (target.kind !== 'sub') warn(file, where, `next zeigt auf "${o.next}" (Art ${target.kind}) – gedacht ist ein subEvent`);
    }
    checkText(o.text, file, where, false);
  };

  const checkText = (t: unknown, file: string, where: string, required: boolean) => {
    if (t === undefined || t === null) {
      if (required) err(file, where, 'Text fehlt');
      return;
    }
    if (typeof t !== 'string') return err(file, where, 'Text muss eine Zeichenkette sein');
    if (required && !t.trim()) err(file, where, 'Text ist leer');
    if (/"/.test(t)) warn(file, where, 'gerade Anführungszeichen – bitte „…“ verwenden');
    if (/\bTODO\b|lorem ipsum/i.test(t)) warn(file, where, 'Platzhaltertext');
    if (t.length > 1100) warn(file, where, `sehr langer Text (${t.length} Zeichen)`);
    if (/ {2,}\S/.test(t.replace(/\n/g, ' ').trim()) && !/\n/.test(t)) warn(file, where, 'doppelte Leerzeichen');
  };

  // ---------- events ----------
  for (const ev of Object.values(c.events)) {
    const f = ev.file ?? '?';
    const w = `Ereignis ${ev.id}`;
    unknownKeys(ev, EVENT_KEYS, f, w);
    if (!['side', 'stage', 'strand', 'sub', 'fallback'].includes(ev.kind)) err(f, w, `kind "${ev.kind}" unbekannt`);
    if (!/^[a-z0-9_]+$/.test(ev.id)) err(f, w, 'id nur aus a–z, 0–9 und _');
    checkText(ev.title, f, `${w} → title`, true);
    checkText(ev.text, f, `${w} → text`, true);
    checkCond(ev.when, f, `${w} → when`);
    if (ev.weight !== undefined && (!isNum(ev.weight) || ev.weight <= 0)) err(f, w, 'weight muss > 0 sein');
    if (ev.image !== undefined && (!isObj(ev.image) || typeof ev.image.scene !== 'string')) err(f, w, 'image braucht scene');
    if (!Array.isArray(ev.options) || ev.options.length === 0) {
      err(f, w, 'keine Optionen – Ereignis hat keinen Ausgang');
      continue;
    }
    if (ev.options.length > 5) err(f, w, `${ev.options.length} Optionen – höchstens 5`);
    if (ev.options.length === 1 && ev.kind === 'side') warn(f, w, 'nur eine Option – mindestens 2 sind schöner');

    let hasFreeExit = false;
    ev.options.forEach((opt: Option, i) => {
      const ow = `${w} → Option ${i + 1}`;
      if (!isPlain(opt)) return err(f, ow, 'Option ist kein Objekt');
      unknownKeys(opt, OPTION_KEYS, f, ow);
      checkText(opt.text, f, `${ow} → text`, true);
      checkCond(opt.when, f, `${ow} → when`);
      unknownKeys(opt.requires, REQUIRE_KEYS, f, `${ow} → requires`);
      unknownKeys(opt.cost, COST_KEYS, f, `${ow} → cost`);
      if (opt.cost?.item && !c.items[opt.cost.item]) err(f, ow, `cost.item "${opt.cost.item}" existiert nicht`);
      for (const [k, v] of Object.entries(opt.requires?.stats ?? {})) {
        if (!(STAT_KEYS as readonly string[]).includes(k)) err(f, ow, `requires: Wert "${k}" unbekannt`);
        else if ((v ?? 0) > MAX_REACHABLE_STAT) err(f, ow, `requires ${k} ${v} ist praktisch unerreichbar`);
      }
      if (opt.check) {
        unknownKeys(opt.check, CHECK_KEYS, f, `${ow} → check`);
        if (!(STAT_KEYS as readonly string[]).includes(opt.check.stat)) err(f, ow, `check.stat "${opt.check.stat}" unbekannt (${STAT_KEYS.join(', ')})`);
        if (!isNum(opt.check.difficulty)) err(f, ow, 'check.difficulty fehlt');
        for (const it of Object.keys(opt.check.itemBonus ?? {})) if (!c.items[it]) err(f, ow, `itemBonus: Item "${it}" existiert nicht`);
        if (!opt.success) err(f, ow, 'Probe ohne success-Ausgang');
        if (!opt.failure) err(f, ow, 'Probe ohne failure-Ausgang');
        if (opt.result) err(f, ow, 'Probe mit result – nur success/failure verwenden');
      } else if (opt.success || opt.failure) {
        err(f, ow, 'success/failure ohne check – result verwenden');
      }
      checkOutcome(opt.result, f, `${ow} → result`, ev);
      checkOutcome(opt.success, f, `${ow} → success`, ev);
      checkOutcome(opt.failure, f, `${ow} → failure`, ev);
      if (!opt.when && !opt.requires && !opt.cost) hasFreeExit = true;
    });
    if (!hasFreeExit) err(f, w, 'keine Option ohne Bedingung/Kosten – Spieler kann festsitzen');
  }

  // sub events must be reachable; chains of `next` must terminate
  for (const ev of Object.values(c.events)) {
    if (ev.kind === 'sub' && !nextTargets.has(ev.id) && !chainTargets.has(ev.id)) warn(ev.file ?? '?', `Ereignis ${ev.id}`, 'subEvent wird von keinem next/chain erreicht');
  }
  const terminates = new Map<string, boolean>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const ev of Object.values(c.events)) {
      if (terminates.get(ev.id)) continue;
      let ok = (ev.options ?? []).some((opt) => isObj(opt) && !opt.result && !opt.success && !opt.failure);
      forEachOutcome(ev, (o) => {
        if (!o.next || terminates.get(o.next)) ok = true;
      });
      if (!ev.options?.length) ok = false;
      if (ok) {
        terminates.set(ev.id, true);
        changed = true;
      }
    }
  }
  for (const ev of Object.values(c.events)) {
    if (!terminates.get(ev.id) && ev.options?.length) err(ev.file ?? '?', `Ereignis ${ev.id}`, 'jede Option führt per next im Kreis – Ereignis endet nie');
  }

  // ---------- tables ----------
  for (const cls of Object.values(c.classes)) {
    const f = 'classes.yaml', w = `Klasse ${cls.id}`;
    unknownKeys(cls, ['id', 'name', 'description', 'stats', 'hp', 'startItems', 'startSkills', 'levelSkills'], f, w);
    if (!cls.name?.m || !cls.name?.f) err(f, w, 'name braucht m und f');
    for (const k of STAT_KEYS) if (!isNum(cls.stats?.[k])) err(f, w, `stats.${k} fehlt`);
    if (!isNum(cls.hp?.base) || !isNum(cls.hp?.perLevel)) err(f, w, 'hp.base/hp.perLevel fehlen');
    for (const i of cls.startItems ?? []) if (!c.items[i]) err(f, w, `Start-Item "${i}" existiert nicht`);
    for (const s of cls.startSkills ?? []) if (!c.skills[s]) err(f, w, `Start-Skill "${s}" existiert nicht`);
    for (const s of Object.keys(cls.levelSkills ?? {})) if (!c.skills[s]) err(f, w, `Stufen-Skill "${s}" existiert nicht`);
    const slots = (cls.startItems ?? []).map((i) => c.items[i]?.slot).filter(Boolean);
    if (new Set(slots).size !== slots.length) warn(f, w, 'mehrere Start-Items für denselben Platz – nur das erste wird angelegt');
  }

  for (const it of Object.values(c.items)) {
    const f = 'items', w = `Item ${it.id}`;
    unknownKeys(it, ['id', 'name', 'description', 'rarity', 'slot', 'story', 'consumable', 'price', 'category', 'stats', 'hp', 'maxMana', 'armor', 'damage', 'scaling', 'weaponType', 'spell', 'defenseWindow', 'guardCharges', 'use', 'sprite'], f, w);
    if (!it.name) err(f, w, 'name fehlt');
    if (!it.description) warn(f, w, 'description fehlt');
    if (!(RARITIES as readonly string[]).includes(it.rarity)) err(f, w, `rarity "${it.rarity}" unbekannt`);
    if (it.slot && !(SLOTS as readonly string[]).includes(it.slot)) err(f, w, `slot "${it.slot}" unbekannt`);
    if (it.spell && !c.skills[it.spell]) err(f, w, `Zauber "${it.spell}" existiert nicht`);
    if (it.damage && !isRange(it.damage)) err(f, w, 'damage muss [min, max] sein');
    if (it.slot === 'weapon' && !it.damage) warn(f, w, 'Waffe ohne damage');
    if (it.scaling && !(STAT_KEYS as readonly string[]).includes(it.scaling)) err(f, w, `scaling "${it.scaling}" unbekannt`);
    for (const k of Object.keys(it.stats ?? {})) if (!(STAT_KEYS as readonly string[]).includes(k)) err(f, w, `stats.${k} unbekannt`);
    if (it.guardCharges && it.rarity !== 'legendary') warn(f, w, 'guardCharges sind für legendäre Items gedacht');
    if (it.consumable && !it.use) warn(f, w, 'Verbrauchsgut ohne use-Effekte');
    checkEffects(it.use, f, `${w} → use`);
    if (!it.story && it.price === undefined) warn(f, w, 'kein price');
    if (it.sprite && parts) {
      if (!it.slot) warn(f, w, 'sprite ohne slot wird nie gezeigt');
      else if (!parts.has(`${it.slot}:${it.sprite}:m`)) err(f, w, `Sprite "${it.sprite}" fehlt für Platz ${it.slot} (tools/sprites.yaml)`);
    }
  }

  for (const sk of Object.values(c.skills)) {
    const f = 'skills.yaml', w = `Skill ${sk.id}`;
    unknownKeys(sk, ['id', 'name', 'description', 'mana', 'element', 'power', 'heal', 'target', 'status', 'anim'], f, w);
    if (!['enemy', 'self', 'allEnemies'].includes(sk.target)) err(f, w, `target "${sk.target}" unbekannt`);
    if (!isNum(sk.mana)) err(f, w, 'mana fehlt');
    for (const p of [sk.power, sk.heal]) if (p && !(STAT_KEYS as readonly string[]).includes(p.stat)) err(f, w, `stat "${p.stat}" unbekannt`);
  }

  const enemySet = enemySprites ? new Set(enemySprites) : undefined;
  for (const en of Object.values(c.enemies)) {
    const f = 'enemies', w = `Gegner ${en.id}`;
    unknownKeys(en, ['id', 'name', 'description', 'tier', 'rarity', 'regions', 'hp', 'armor', 'evasion', 'xp', 'weaknesses', 'resistances', 'attacks', 'loot', 'boss', 'family', 'sprite'], f, w);
    if (enemySet && !enemySet.has(en.sprite ?? en.id) && (en.boss || en.regions?.length)) warn(f, w, `kein Sprite "${en.sprite ?? en.id}" – im Kampf erscheint ein Platzhalter`);
    if (en.family !== undefined && !ENEMY_FAMILIES.includes(en.family)) err(f, w, `Familie "${en.family}" unbekannt (${ENEMY_FAMILIES.join(', ')})`);
    if (!en.boss && en.regions?.length && !en.family) warn(f, w, 'keine family – Begegnungen mit Familienfilter finden diesen Gegner nie');
    if (!isNum(en.tier) || en.tier < 1 || en.tier > 10) err(f, w, 'tier muss 1–10 sein');
    if (!(RARITIES as readonly string[]).includes(en.rarity) || en.rarity === ('cursed' as string)) err(f, w, `rarity "${en.rarity}" ungültig`);
    for (const r of en.regions ?? []) if (r !== 'any' && !c.regions[r]) err(f, w, `Region "${r}" existiert nicht`);
    if (!Array.isArray(en.attacks) || en.attacks.length === 0) err(f, w, 'keine Angriffe');
    for (const a of en.attacks ?? []) {
      if (!(DEFENSE_KINDS as readonly string[]).includes(a.defense?.kind)) err(f, `${w} → ${a.id}`, `Abwehr "${a.defense?.kind}" unbekannt (${DEFENSE_KINDS.join(', ')})`);
      if (a.defense?.kind === 'sequence' && !a.defense.beats) warn(f, `${w} → ${a.id}`, 'Folge ohne beats');
    }
    for (const l of en.loot ?? []) {
      if (!isNum(l.chance) || l.chance < 0 || l.chance > 100) err(f, w, 'Beute-Chance muss 0–100 sein');
      if (l.item && !c.items[l.item]) err(f, w, `Beute-Item "${l.item}" existiert nicht`);
      if (!l.item && !l.gold) err(f, w, 'Beute-Eintrag ohne item oder gold');
    }
  }

  for (const r of Object.values(c.regions)) {
    for (const k of Object.keys(r.weather ?? {})) if (!(WEATHERS as readonly string[]).includes(k)) err('regions.yaml', `Region ${r.id}`, `Wetter "${k}" unbekannt`);
    if (!r.weather || Object.keys(r.weather).length === 0) err('regions.yaml', `Region ${r.id}`, 'keine Wettertabelle');
    // random encounters: every danger window of a playable route should have enemies here
    const onRoute = Object.values(c.stories).some((s) => s.route?.includes(r.id) && Object.values(c.events).some((e) => e.story === s.id));
    const windows = c.config.dangerByStage;
    if (onRoute && Array.isArray(windows)) {
      const tiers = Object.values(c.enemies).filter((e) => !e.boss && (e.regions.includes(r.id) || e.regions.includes('any'))).map((e) => e.tier);
      const gaps = windows.filter(([lo, hi]) => !tiers.some((t) => t >= lo && t <= hi)).map(([lo, hi]) => `${lo}–${hi}`);
      if (gaps.length) warn('regions.yaml', `Region ${r.id}`, `keine Zufallsgegner in Gefahrstufe ${gaps.join(', ')}`);
    }
  }

  for (const s of Object.values(c.stories)) {
    const f = `stories/${s.id}`, w = `Story ${s.id}`;
    if (!c.regions[s.startRegion]) err(f, w, `startRegion "${s.startRegion}" existiert nicht`);
    if (s.startTime && !(TIMES as readonly string[]).includes(s.startTime)) err(f, w, `startTime "${s.startTime}" unbekannt`);
    for (const r of s.route ?? []) if (!c.regions[r]) err(f, w, `Route-Region "${r}" existiert nicht`);
    if (!c.enemies[s.boss]) err(f, w, `Boss "${s.boss}" existiert nicht`);
    else if (c.enemies[s.boss].boss !== 'final') warn(f, w, `Boss "${s.boss}" ist nicht als boss: final markiert`);
    const missingIntro = Object.keys(c.classes).filter((cls) => !s.intro?.byClass?.[cls]);
    if (missingIntro.length) warn(f, w, `Herkunftstext fehlt für: ${missingIntro.join(', ')}`);
    for (const k of Object.keys(s.intro?.byClass ?? {})) if (!c.classes[k]) err(f, w, `Herkunft für unbekannte Klasse "${k}"`);
    if (!s.endings?.length) err(f, w, 'keine Enden definiert');
    if (s.stageCount < 2) warn(f, w, `nur ${s.stageCount} Etappen`);
    const stageEvents = Object.values(c.events).filter((e) => e.kind === 'stage' && e.story === s.id);
    const usesEnd = stageEvents.concat(Object.values(c.events).filter((e) => e.kind === 'sub' && e.file === stageEvents[0]?.file))
      .some((e) => JSON.stringify(e.options).includes('"endRun"'));
    if (!usesEnd) warn(f, w, 'kein endRun-Effekt – die Story kann nicht gewonnen werden');
  }

  for (const st of Object.values(c.strands)) {
    const f = `strands/${st.id}`, w = `Strang ${st.id}`;
    if (!(STRAND_DIFFICULTIES as readonly string[]).includes(st.difficulty)) err(f, w, `difficulty "${st.difficulty}" unbekannt`);
    for (const r of st.regions ?? []) if (r !== 'any' && !c.regions[r]) err(f, w, `Region "${r}" existiert nicht`);
    if (!isRange(st.window)) err(f, w, 'window muss [vonEtappe, bisEtappe] sein');
    if (!st.steps?.length) err(f, w, 'keine Schritte');
    if (st.steps && (st.steps.length < 3 || st.steps.length > 5)) warn(f, w, `${st.steps.length} Schritte – geplant sind 3–5`);
  }

  for (const h of Object.values(c.heroes)) {
    if (h.gender !== 'm' && h.gender !== 'f') err('heroes.yaml', `Held ${h.id}`, 'gender muss m oder f sein');
  }

  // ---------- music ----------
  for (const id of REQUIRED_SONGS) if (!c.music[id]) err('music.yaml', `Musik ${id}`, 'fehlt (wird vom Spiel benutzt)');
  for (const song of Object.values(c.music)) {
    const w = `Musik ${song.id}`;
    if (!(song.tempo >= 40 && song.tempo <= 240)) err('music.yaml', w, 'tempo muss zwischen 40 und 240 liegen');
    if (!Array.isArray(song.channels) || !song.channels.length) {
      err('music.yaml', w, 'keine channels');
      continue;
    }
    song.channels.forEach((ch, i) => {
      if (!(WAVES as readonly string[]).includes(ch.wave)) err('music.yaml', w, `Kanal ${i + 1}: wave "${ch.wave}" unbekannt (${WAVES.join(', ')})`);
      const bad = songTokens(ch.notes ?? '').filter((t) => !(ch.wave === 'noise' ? NOISE_TOKEN : NOTE_TOKEN).test(t));
      if (bad.length) err('music.yaml', w, `Kanal ${i + 1}: unbekannte Schritte ${[...new Set(bad)].slice(0, 5).join(' ')}`);
      if (!songTokens(ch.notes ?? '').length) err('music.yaml', w, `Kanal ${i + 1}: keine Noten`);
    });
  }

  // ---------- supply: enough side events per region ----------
  const routeRegions = new Set(Object.values(c.stories).flatMap((s) => s.route ?? []));
  for (const r of routeRegions) {
    const n = Object.values(c.events).filter((e) => {
      if (e.kind !== 'side') return false;
      const reg = e.when?.region;
      return reg === undefined || reg === r || (Array.isArray(reg) && reg.includes(r));
    }).length;
    if (n < 8) warn('events', `Region ${r}`, `nur ${n} Nebenereignisse – Wiederholungen wahrscheinlich (Ziel ≥ 15)`);
  }
  const fallbacks = Object.values(c.events).filter((e) => e.kind === 'fallback' && !e.when);
  if (fallbacks.length === 0) err('events', 'fallback', 'kein bedingungsloses fallback-Ereignis – das Spiel kann ohne Ereignis dastehen');

  for (const f of flagsSet) if (!flagsRead.has(f)) {
    // flags that are only set are fine (journal, achievements); no finding
  }
  return out;
}
