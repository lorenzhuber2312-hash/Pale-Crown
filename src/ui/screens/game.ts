// Main screen: status line, event card (scene + text), options pinned to the bottom, HUD with portrait.
import { button, h, paragraphs } from '../dom.ts';
import type { App } from '../app.ts';
import { TIMES } from '../../engine/types.ts';
import { createPixelView } from '../../render/pixelCanvas.ts';
import { drawScene, SCENE_H, SCENE_W } from '../../render/scenes.ts';
import { maxHp, maxMana } from '../../engine/stats.ts';
import { formatChange, heroClassName, makeT, statName } from '../format.ts';
import { bar, portraitCanvas } from './common.ts';
import { endScreen } from './end.ts';
import { sheetScreen } from './sheet.ts';
import { journalScreen } from './journal.ts';
import { titleScreen } from './title.ts';
import { battleScreen } from './battle.ts';
import { bagOverflow } from '../../engine/inventory.ts';
import { playMusic } from '../../audio/audio.ts';

export function gameScreen(app: App): HTMLElement {
  const s = app.session!;
  const run = s.run;
  const c = app.c;
  const t = makeT(c);

  if (run.ended) return endScreen(app);

  const root = h('div', { class: 'screen game-screen' });
  const status = h('div', { class: 'status-line' },
    h('span', null, `Tag ${run.day}`),
    h('span', null, t('time.' + TIMES[run.time])),
    h('span', null, t('weather.' + run.weather)),
    h('span', { class: 'status-region' }, c.regions[run.region]?.name ?? run.region),
  );

  const hud = h('div', { class: 'hud' },
    button([portraitCanvas(app, run.hero.heroId, 4, 'slate', run.hero.equipment), h('span', { class: 'hud-portrait-label' }, 'Held')], () => app.show(sheetScreen), 'hud-portrait', { 'aria-label': 'Held und Inventar' }),
    h('div', { class: 'hud-info' },
      h('div', { class: 'hud-name' }, run.hero.name, h('span', { class: 'small' }, ` · ${heroClassName(c, run.hero)} · St. ${run.hero.level}`),
        run.hero.unspentPoints > 0 ? h('span', { class: 'badge' }, `+${run.hero.unspentPoints}`) : null),
      bar(run.hero.hp, maxHp(c, run.hero), 'bar-hp', 'Lebenspunkte'),
      bar(run.hero.mana, maxMana(c, run.hero), 'bar-mana', 'Mana'),
      h('div', { class: 'hud-gold small' }, `${run.hero.gold} Gold · ${run.score} Punkte`),
    ),
    h('div', { class: 'hud-buttons' },
      button('Tagebuch', () => app.show(journalScreen), 'btn btn-small'),
      button('Menü', () => app.show(titleScreen), 'btn btn-small'),
    ),
  );

  const view = createPixelView(SCENE_W, SCENE_H, 'scene');
  const card = h('article', { class: 'event-card panel' });
  const actions = h('div', { class: 'actions' });
  const stage = h('div', { class: 'scene-stage' }, view.canvas);
  const fit = () => view.fit(Math.min(window.innerWidth, 560));
  const onResize = () => fit();
  window.addEventListener('resize', onResize);
  app.onLeave(() => window.removeEventListener('resize', onResize));

  const drawFor = (scene: string | undefined, seed: string) => {
    drawScene(view.ctx, { scene: scene ?? c.regions[run.region].scene, time: TIMES[run.time], weather: run.weather, seed });
    requestAnimationFrame(fit);
  };

  const after = () => {
    void app.saveRun();
    if (run.ended) {
      app.show(endScreen);
      return;
    }
    app.show(gameScreen);
  };

  if (run.combat) {
    const pending = run.combat;
    return battleScreen(app, run, {
      enemies: pending.spec.enemies,
      canFlee: pending.spec.canFlee,
      strong: pending.spec.strong,
      state: pending.battle,
      onTurn: (b) => {
        pending.battle = b;
        void app.saveRun();
      },
      onDone: (result, cause) => {
        s.endCombat(result, cause);
        after();
      },
    });
  }
  playMusic('travel');
  if (run.outcome) {
    const o = run.outcome;
    const ev = c.events[run.current ?? ''] ?? c.events[run.currentRoot ?? ''];
    drawFor(ev?.image?.scene, ev?.id ?? 'outcome');
    const chips = o.changes.map((ch) => formatChange(c, ch)).filter((x): x is string => !!x);
    card.append(h('h1', { class: 'event-title' }, o.title));
    if (o.success !== undefined) card.append(h('p', { class: `result-tag ${o.success ? 'ok' : 'fail'}` }, o.success ? 'Gelungen' : 'Misslungen'));
    card.append(h('div', { class: 'event-text' }, paragraphs(o.text ?? '')));
    if (chips.length) card.append(h('ul', { class: 'chips' }, chips.map((x) => h('li', null, x))));
    actions.append(button('Weiter', () => { s.continueAfterOutcome(); after(); }, 'btn btn-primary'));
  } else {
    const ev = s.ensureEvent();
    void app.saveRun();
    drawFor(ev.image?.scene, ev.id);
    card.append(h('h1', { class: 'event-title' }, ev.title), h('div', { class: 'event-text' }, paragraphs(ev.text)));
    const over = bagOverflow(c, run.hero);
    if (over) {
      card.append(h('p', { class: 'warn-box' }, `Deine Tasche quillt über. Lege ${over === 1 ? 'einen Gegenstand' : `${over} Gegenstände`} ab, bevor du weiterziehst.`));
      actions.append(button('Tasche ordnen', () => app.show((a) => sheetScreen(a, 'bag')), 'btn btn-primary'));
    }
    for (const o of over ? [] : s.options()) {
      let badge: HTMLElement | null = null;
      if (o.lock) {
        const need = o.lock.stat ? `${statName(c, o.lock.stat, true)} ${o.lock.value}` : o.lock.gold ? `${o.lock.gold} Gold` : `${o.lock.mana} Mana`;
        badge = h('span', { class: 'opt-badge lock' }, `benötigt ${need}`);
      } else if (o.chance !== undefined) {
        badge = h('span', { class: 'opt-badge chance' }, `${o.chance} %`, h('small', null, statName(c, o.checkStat!, true)));
      }
      actions.append(button([h('span', { class: 'opt-text' }, o.text), badge], () => {
        s.choose(o.index);
        after();
      }, `btn option ${o.lock ? 'locked' : ''}`, { disabled: !o.enabled }));
    }
  }

  root.append(status, stage, h('div', { class: 'scroll' }, card), actions, hud);
  return root;
}
