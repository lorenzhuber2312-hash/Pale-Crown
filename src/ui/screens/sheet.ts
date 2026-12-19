// Hero sheet: stats with level-up point allocation, equipment and bag. Full inventory follows in stage 4.
import { button, h } from '../dom.ts';
import type { App } from '../app.ts';
import { STAT_KEYS, type Slot } from '../../engine/types.ts';
import { effectiveStats, maxHp, maxMana, armorValue, xpForNextLevel } from '../../engine/stats.ts';
import { spendPoint } from '../../engine/progression.ts';
import { heroClassName, makeT, statName } from '../format.ts';
import { portraitCanvas, screenHeader } from './common.ts';
import { gameScreen } from './game.ts';
import { RARITY_COLOR, COLORS } from '../../render/palette.ts';

export function sheetScreen(app: App): HTMLElement {
  const c = app.c;
  const t = makeT(c);
  const root = h('div', { class: 'screen sheet-screen' });
  const render = () => {
    const hero = app.run!.hero;
    const eff = effectiveStats(c, hero);
    const itemLabel = (id: string, plus?: number) => {
      const it = c.items[id];
      return h('span', { style: `color:${COLORS[RARITY_COLOR[it?.rarity ?? 'common']]}` }, it?.name ?? id, plus ? ` +${plus}` : '');
    };
    root.replaceChildren(
      screenHeader('Held', () => app.show(gameScreen)),
      h('div', { class: 'scroll' },
        h('div', { class: 'sheet-head panel' }, portraitCanvas(app, hero.heroId, 96),
          h('div', null,
            h('h2', null, hero.name),
            h('p', { class: 'small' }, `${heroClassName(c, hero)} · Stufe ${hero.level}`),
            h('p', { class: 'small' }, `EP ${hero.xp}/${xpForNextLevel(hero.level)} · LP ${hero.hp}/${maxHp(c, hero)} · Mana ${hero.mana}/${maxMana(c, hero)} · Rüstung ${armorValue(c, hero)}`),
          )),
        h('h2', null, hero.unspentPoints ? `Werte – ${hero.unspentPoints} Punkte frei` : 'Werte'),
        h('div', { class: 'panel' }, STAT_KEYS.map((k) =>
          h('div', { class: 'alloc-row' },
            h('span', { class: 'alloc-name' }, statName(c, k)),
            h('span', { class: 'alloc-value num' }, eff[k], eff[k] !== hero.baseStats[k] ? h('small', null, ` (${hero.baseStats[k]})`) : null),
            hero.unspentPoints > 0 ? button('+', () => { spendPoint(c, hero, k); void app.saveRun(); render(); }, 'btn btn-square', { 'aria-label': `${statName(c, k)} erhöhen` }) : null,
          ))),
        h('h2', null, 'Ausrüstung'),
        h('ul', { class: 'panel equip-list' }, hero.unlockedSlots.map((slot: Slot) => {
          const e = hero.equipment[slot];
          return h('li', null, h('span', { class: 'dim' }, t('slot.' + slot)), e ? itemLabel(e.item, e.plus) : h('span', { class: 'dim' }, '—'));
        })),
        h('h2', null, `Tasche (${hero.bag.length}/${hero.bagSize})`),
        h('ul', { class: 'panel equip-list' }, hero.bag.length ? hero.bag.map((e) => h('li', null, itemLabel(e.item), e.count > 1 ? h('span', null, `×${e.count}`) : null)) : h('li', { class: 'dim' }, 'leer')),
      ),
    );
  };
  render();
  return root;
}
