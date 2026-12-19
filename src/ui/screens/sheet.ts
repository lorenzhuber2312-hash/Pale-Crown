// Hero screen: three tabs – stats and skills, worn equipment, bag. Tapping an item opens its detail sheet
// (compare, equip, take off, use, throw away). Rules live in src/engine/inventory.ts.
import { button, h } from '../dom.ts';
import type { App } from '../app.ts';
import { SLOTS, STAT_KEYS, type Content, type InventoryEntry, type ItemDef, type Slot, type StatKey } from '../../engine/types.ts';
import { effectiveStats, forgeFactor, maxHp, maxMana, xpForNextLevel } from '../../engine/stats.ts';
import { spendPoint } from '../../engine/progression.ts';
import {
  INVENTORY_ERROR_TEXT, bagOverflow, bagUsed, discard, equip, heroNumbers, isCurseLocked, previewEquip, unequip,
  type Delta, type InventoryError,
} from '../../engine/inventory.ts';
import { usableSkills } from '../../engine/combat/battle.ts';
import { formatChange, heroClassName, makeT, statName } from '../format.ts';
import { confirmDialog, portraitCanvas, screenHeader, toast } from './common.ts';
import { gameScreen } from './game.ts';
import { RARITY_COLOR, COLORS } from '../../render/palette.ts';

type Tab = 'stats' | 'gear' | 'bag';
let lastTab: Tab = 'stats';

/** Opens the hero screen; `tab` picks the starting tab (e.g. 'bag' when the bag overflows). */
export function sheetScreen(app: App, tab?: Tab): HTMLElement {
  if (tab) lastTab = tab;
  const c = app.c;
  const t = makeT(c);
  const root = h('div', { class: 'screen sheet-screen' });

  const rarityStyle = (def: ItemDef | undefined) => `color:${COLORS[RARITY_COLOR[def?.rarity ?? 'common']]}`;

  const render = () => {
    const run = app.run!;
    const hero = run.hero;
    const tabs = h('div', { class: 'tabs', role: 'tablist' },
      ([['stats', 'Werte'], ['gear', 'Ausrüstung'], ['bag', 'Tasche']] as [Tab, string][]).map(([id, label]) =>
        button([label, id === 'stats' && hero.unspentPoints ? h('span', { class: 'badge' }, `+${hero.unspentPoints}`) : null,
          id === 'bag' && bagOverflow(c, hero) ? h('span', { class: 'badge warn' }, '!') : null],
        () => { lastTab = id; render(); }, `btn tab ${lastTab === id ? 'selected' : ''}`, { role: 'tab', 'aria-selected': lastTab === id ? 'true' : 'false' })),
    );
    const body = lastTab === 'stats' ? statsTab() : lastTab === 'gear' ? gearTab() : bagTab();
    root.replaceChildren(screenHeader('Held', () => app.show(gameScreen)), tabs, h('div', { class: 'scroll' }, body));
  };

  const head = () => {
    const hero = app.run!.hero;
    return h('div', { class: 'sheet-head panel' }, portraitCanvas(app, hero.heroId, 8, 'slate', hero.equipment),
      h('div', null,
        h('h2', null, hero.name),
        h('p', { class: 'small' }, `${heroClassName(c, hero)} · Stufe ${hero.level}`),
        h('p', { class: 'small' }, `EP ${hero.xp}/${xpForNextLevel(hero.level)} · LP ${hero.hp}/${maxHp(c, hero)} · Mana ${hero.mana}/${maxMana(c, hero)}`),
        h('p', { class: 'small' }, `${hero.gold} Gold`),
      ));
  };

  const statsTab = () => {
    const run = app.run!;
    const hero = run.hero;
    const eff = effectiveStats(c, hero);
    const nums = heroNumbers(c, hero);
    const wand = hero.equipment.weapon && c.items[hero.equipment.weapon.item]?.spell;
    return [
      head(),
      h('h2', null, hero.unspentPoints ? `Werte – ${hero.unspentPoints} Punkte frei` : 'Werte'),
      h('div', { class: 'panel' }, STAT_KEYS.map((k) =>
        h('div', { class: 'alloc-row' },
          h('span', { class: 'alloc-name' }, statName(c, k)),
          h('span', { class: 'alloc-value num' }, eff[k], eff[k] !== hero.baseStats[k] ? h('small', null, ` (${hero.baseStats[k]})`) : null),
          hero.unspentPoints > 0 ? button('+', () => { spendPoint(c, hero, k); void app.saveRun(); render(); }, 'btn btn-square', { 'aria-label': `${statName(c, k)} erhöhen` }) : null,
        ))),
      h('ul', { class: 'panel kv-list' },
        h('li', null, h('span', { class: 'dim' }, 'Schaden'), h('span', { class: 'num' }, nums.damage ? `${nums.damage[0]}–${nums.damage[1]}` : '—')),
        h('li', null, h('span', { class: 'dim' }, 'Rüstung'), h('span', { class: 'num' }, nums.armor)),
        h('li', null, h('span', { class: 'dim' }, 'Abwehrfenster'), h('span', { class: 'num' }, `+${nums.defenseWindow} %`)),
      ),
      h('h2', null, 'Fähigkeiten'),
      h('ul', { class: 'panel skill-list' }, usableSkills(c, run).map((sk) =>
        h('li', null,
          h('div', { class: 'skill-top' }, h('span', { class: 'skill-name' }, sk.name), h('span', { class: 'skill-mana num' }, `${sk.mana} Mana`)),
          h('p', { class: 'small' }, sk.description, sk.id === wand && !hero.skills.includes(sk.id) ? h('em', null, ' – durch die Waffe') : null),
        ))),
    ];
  };

  const gearTab = () => {
    const hero = app.run!.hero;
    return [
      h('div', { class: 'gear-view panel' }, portraitCanvas(app, hero.heroId, 8, 'slate', hero.equipment)),
      h('ul', { class: 'item-rows' }, SLOTS.map((slot: Slot) => {
        const unlocked = hero.unlockedSlots.includes(slot);
        const e = hero.equipment[slot];
        const def = e && c.items[e.item];
        if (!unlocked) return h('li', null, h('div', { class: 'item-row locked' }, h('span', { class: 'item-slot' }, t('slot.' + slot)), h('span', { class: 'dim' }, 'noch verschlossen')));
        return h('li', null, button([
          h('span', { class: 'item-slot' }, t('slot.' + slot)),
          def ? h('span', { class: 'item-name', style: rarityStyle(def) }, def.name, e.plus ? ` +${e.plus}` : '') : h('span', { class: 'dim' }, '—'),
          isCurseLocked(c, e) ? h('span', { class: 'item-tag cursed' }, 'Fluch') : null,
        ], () => { if (e) itemSheet({ slot }); }, 'item-row', { disabled: !e }));
      })),
    ];
  };

  const bagTab = () => {
    const hero = app.run!.hero;
    const over = bagOverflow(c, hero);
    const normal = hero.bag.map((e, i) => [e, i] as const).filter(([e]) => !c.items[e.item]?.story);
    const story = hero.bag.map((e, i) => [e, i] as const).filter(([e]) => c.items[e.item]?.story);
    const row = (e: InventoryEntry, i: number) => {
      const def = c.items[e.item];
      return h('li', null, button([
        h('span', { class: 'item-name', style: rarityStyle(def) }, def?.name ?? e.item, e.plus ? ` +${e.plus}` : ''),
        h('span', { class: 'item-sub small' }, def?.slot ? t('slot.' + def.slot) : def?.consumable ? 'Verbrauchsgut' : def?.story ? 'Besonderes' : ''),
        e.count > 1 ? h('span', { class: 'item-count num' }, `×${e.count}`) : null,
      ], () => itemSheet({ bag: i }), 'item-row'));
    };
    return [
      over ? h('p', { class: 'warn-box' }, `Zu viel Gepäck: Lege ${over === 1 ? 'einen Gegenstand' : `${over} Gegenstände`} ab, bevor du weiterziehst.`) : null,
      h('h2', null, `Tasche (${bagUsed(c, hero)}/${hero.bagSize})`),
      normal.length ? h('ul', { class: 'item-rows' }, normal.map(([e, i]) => row(e, i))) : h('p', { class: 'dim' }, 'Die Tasche ist leer.'),
      story.length ? h('h2', null, 'Besonderes') : null,
      story.length ? h('ul', { class: 'item-rows' }, story.map(([e, i]) => row(e, i))) : null,
    ];
  };

  /** Bottom sheet with an item's description, numbers, comparison and actions. */
  const itemSheet = (where: { bag: number } | { slot: Slot }) => {
    const run = app.run!;
    const hero = run.hero;
    const entry = 'bag' in where ? hero.bag[where.bag] : hero.equipment[where.slot];
    const def = entry && c.items[entry.item];
    if (!entry || !def) return;
    const overlay = h('div', { class: 'overlay sheet-overlay' });
    const close = () => overlay.remove();
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) close(); });
    const done = (err: InventoryError | null, msg?: string) => {
      if (err) { toast(INVENTORY_ERROR_TEXT[err]); return; }
      void app.saveRun();
      close();
      render();
      if (msg) toast(msg);
    };

    const deltas = def.story ? [] : 'bag' in where ? (def.slot ? previewEquip(c, hero, { equip: where.bag }) : []) : previewEquip(c, hero, { unequip: where.slot });
    const cursedLock = isCurseLocked(c, entry);
    const actions: HTMLElement[] = [];
    if ('slot' in where) {
      actions.push(button('Ablegen', () => done(unequip(c, hero, where.slot)), 'btn', { disabled: cursedLock }));
    } else if (def.slot) {
      actions.push(button('Anlegen', () => done(equip(c, hero, where.bag)), 'btn btn-primary'));
    } else if (def.consumable) {
      actions.push(button('Benutzen', () => {
        const { error, changes } = app.session!.useItem(where.bag);
        done(error, changes.map((ch) => formatChange(c, ch)).filter(Boolean).join(' · ') || undefined);
      }, 'btn btn-primary'));
    }
    if ('bag' in where && !def.story) {
      actions.push(button('Wegwerfen', () => confirmDialog(`${def.name} wegwerfen? Es ist danach verloren.`, 'Wegwerfen', () => done(discard(c, hero, where.bag))), 'btn btn-danger'));
    }

    overlay.append(h('div', { class: 'item-sheet panel', role: 'dialog', 'aria-label': def.name },
      h('div', { class: 'item-sheet-head' },
        h('h2', { style: rarityStyle(def) }, def.name, entry.plus ? ` +${entry.plus}` : ''),
        h('p', { class: 'small' }, [t('rarity.' + def.rarity), def.slot ? t('slot.' + def.slot) : def.story ? 'Besonderer Gegenstand' : def.consumable ? 'Verbrauchsgut' : null].filter(Boolean).join(' · ')),
      ),
      h('p', { class: 'item-desc' }, def.description),
      h('ul', { class: 'item-props' }, itemProps(c, def, entry).map((p) => h('li', { class: p.bad ? 'bad' : '' }, p.text))),
      def.story ? h('p', { class: 'hint' }, 'Nimmt keinen Platz in der Tasche ein und lässt sich nicht verkaufen.') : null,
      cursedLock ? h('p', { class: 'warn-box' }, INVENTORY_ERROR_TEXT.cursed) : null,
      deltas.some((d) => Math.round(d.amount) !== 0) ? h('div', { class: 'compare' },
        h('p', { class: 'small' }, 'bag' in where ? 'Wenn du es anlegst:' : 'Wenn du es ablegst:'),
        h('ul', { class: 'chips' }, deltas.filter((d) => Math.round(d.amount) !== 0).map((d) => h('li', { class: d.amount > 0 ? 'up' : 'down' }, deltaText(c, d))))) : null,
      h('div', { class: 'dialog-actions' }, ...actions, button('Schließen', close, 'btn')),
    ));
    document.body.append(overlay);
  };

  render();
  return root;
}

const sign = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

function deltaText(c: Content, d: Delta): string {
  const amount = Math.round(d.amount);
  switch (d.key) {
    case 'hp': return `${sign(amount)} LP`;
    case 'mana': return `${sign(amount)} Manavorrat`;
    case 'armor': return `${sign(amount)} Rüstung`;
    case 'damage': return `${sign(amount)} Schaden`;
    case 'defenseWindow': return `${sign(amount)} % Abwehrfenster`;
    default: return `${sign(amount)} ${statName(c, d.key)}`;
  }
}

/** Readable lines for an item's numbers and effects. */
function itemProps(c: Content, def: ItemDef, entry: InventoryEntry): { text: string; bad?: boolean }[] {
  const out: { text: string; bad?: boolean }[] = [];
  if (def.damage) {
    const f = forgeFactor(entry);
    out.push({ text: `Schaden ${Math.round(def.damage[0] * f)}–${Math.round(def.damage[1] * f)}${def.scaling ? `, wächst mit ${statName(c, def.scaling)}` : ''}` });
  }
  if (def.armor) out.push({ text: `${sign(def.armor)} Rüstung` });
  if (def.hp) out.push({ text: `${sign(def.hp)} LP`, bad: def.hp < 0 });
  if (def.maxMana) out.push({ text: `${sign(def.maxMana)} Manavorrat`, bad: def.maxMana < 0 });
  for (const [k, v] of Object.entries(def.stats ?? {})) if (v) out.push({ text: `${sign(v)} ${statName(c, k as StatKey)}`, bad: v < 0 });
  if (def.defenseWindow) out.push({ text: `+${def.defenseWindow} % Abwehrfenster` });
  if (def.guardCharges) out.push({ text: `Fängt ${def.guardCharges}× pro Kampf einen verpassten Schlag ab` });
  if (def.spell) out.push({ text: `Zauber: ${c.skills[def.spell]?.name ?? def.spell}` });
  for (const e of def.use ?? []) {
    if ('hp' in e) out.push({ text: `Heilt ${e.hp} LP` });
    else if ('mana' in e) out.push({ text: `Gibt ${e.mana} Mana zurück` });
    else if ('purify' in e) out.push({ text: 'Bricht den Fluch auf getragener Ausrüstung' });
  }
  if (def.rarity === 'cursed') out.push({ text: 'Verflucht: lässt sich nicht ablegen', bad: true });
  return out;
}
