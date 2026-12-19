// New run: hero face -> class -> main story -> name and free points.
import { button, h } from '../dom.ts';
import type { App } from '../app.ts';
import type { Stats, StatKey } from '../../engine/types.ts';
import { STAT_KEYS } from '../../engine/types.ts';
import { createRun } from '../../engine/state.ts';
import { newSeed, Rng } from '../../engine/rng.ts';
import { className, statName } from '../format.ts';
import { portraitCanvas, screenHeader } from './common.ts';
import { titleScreen } from './title.ts';
import { introScreen } from './intro.ts';

interface Draft {
  step: number;
  heroId?: string;
  classId?: string;
  storyId?: string;
  name: string;
  points: Partial<Stats>;
}

const STEPS = ['Held', 'Klasse', 'Geschichte', 'Aufbruch'];

export function newGameScreen(app: App): HTMLElement {
  const d: Draft = { step: 0, name: '', points: {} };
  const root = h('div', { class: 'screen newgame-screen' });

  const render = () => {
    const body = [renderHero, renderClass, renderStory, renderFinish][d.step]();
    const canNext = [!!d.heroId, !!d.classId, !!d.storyId, true][d.step];
    root.replaceChildren(
      screenHeader(`${STEPS[d.step]} (${d.step + 1}/4)`, () => (d.step === 0 ? app.show(titleScreen) : (d.step--, render()))),
      h('div', { class: 'scroll' }, body),
      h('div', { class: 'bottom-actions' },
        d.step < 3
          ? button('Weiter', () => { d.step++; render(); }, 'btn btn-primary', { disabled: !canNext })
          : button('Aufbrechen', start, 'btn btn-primary'),
      ),
    );
  };

  const renderHero = () => {
    const grid = h('div', { class: 'face-grid', role: 'listbox', 'aria-label': 'Held wählen' });
    for (const hero of Object.values(app.c.heroes)) {
      const b = button(portraitCanvas(app, hero.id, 64), () => {
        d.heroId = hero.id;
        d.name = hero.name;
        render();
      }, `face ${d.heroId === hero.id ? 'selected' : ''}`, { 'aria-label': `Gesicht ${hero.id}`, role: 'option', 'aria-selected': d.heroId === hero.id });
      grid.append(b);
    }
    return h('div', null, h('p', { class: 'hint' }, 'Wähle ein Gesicht. Aussehen und Klasse sind unabhängig voneinander.'), grid);
  };

  const gender = () => app.c.heroes[d.heroId ?? '']?.gender ?? 'f';

  const statBars = (stats: Stats) =>
    h('div', { class: 'stat-mini' }, STAT_KEYS.map((k) =>
      h('div', { class: 'stat-mini-row' },
        h('span', null, statName(app.c, k, true)),
        h('span', { class: 'stat-mini-bar' }, h('span', { style: `width:${stats[k] * 10}%` })),
        h('span', { class: 'num' }, stats[k]),
      )));

  const renderClass = () =>
    h('div', { class: 'card-list' }, Object.values(app.c.classes).map((cls) =>
      button(
        h('div', { class: 'class-card' },
          h('h2', null, className(app.c, cls.id, gender())),
          h('p', null, cls.description),
          statBars(cls.stats),
          h('p', { class: 'small' }, `Lebenspunkte ${cls.hp.base} (+${cls.hp.perLevel} je Stufe)`),
          h('ul', { class: 'item-list' }, cls.startItems.map((id) => {
            const it = app.c.items[id];
            return h('li', { class: it.story ? 'story-item' : '' }, it.name, it.story ? ' ★' : '');
          })),
        ),
        () => { d.classId = cls.id; d.points = {}; render(); },
        `card ${d.classId === cls.id ? 'selected' : ''}`,
      )));

  const renderStory = () => {
    const playable = Object.values(app.c.stories).filter((s) => s.stageCount > 0);
    return h('div', { class: 'card-list' },
      Object.values(app.c.stories).map((s) => {
        const ready = s.stageCount > 0;
        return button(
          h('div', { class: 'story-card' },
            h('h2', null, s.title),
            h('p', null, s.teaser),
            h('p', { class: 'small' }, ready ? `Beginnt in: ${app.c.regions[s.startRegion]?.name}` : 'Noch nicht geschrieben – folgt in einer späteren Etappe.'),
          ),
          () => { d.storyId = s.id; render(); },
          `card ${d.storyId === s.id ? 'selected' : ''}`,
          { disabled: !ready },
        );
      }),
      button(h('div', { class: 'story-card' }, h('h2', null, 'Zufall'), h('p', null, 'Das Schicksal wählt eine der Geschichten.')),
        () => { d.storyId = new Rng(newSeed()).pick(playable).id; render(); }, 'card', { disabled: playable.length === 0 }),
    );
  };

  const renderFinish = () => {
    const cls = app.c.classes[d.classId!];
    const used = Object.values(d.points).reduce((a, b) => a + (b ?? 0), 0);
    const left = app.c.config.startFreePoints - used;
    const input = h('input', { class: 'text-input', type: 'text', maxlength: 18, value: d.name, 'aria-label': 'Name', autocomplete: 'off' });
    input.addEventListener('input', () => (d.name = input.value));
    const row = (k: StatKey) =>
      h('div', { class: 'alloc-row' },
        h('span', { class: 'alloc-name' }, statName(app.c, k)),
        button('−', () => { d.points[k] = (d.points[k] ?? 0) - 1; render(); }, 'btn btn-square', { disabled: !(d.points[k] ?? 0), 'aria-label': `${statName(app.c, k)} verringern` }),
        h('span', { class: 'alloc-value num' }, cls.stats[k] + (d.points[k] ?? 0)),
        button('+', () => { d.points[k] = (d.points[k] ?? 0) + 1; render(); }, 'btn btn-square', { disabled: left <= 0, 'aria-label': `${statName(app.c, k)} erhöhen` }),
      );
    return h('div', { class: 'finish' },
      h('div', { class: 'finish-hero' }, portraitCanvas(app, d.heroId!, 96),
        h('div', null,
          h('label', { class: 'label' }, 'Name', input),
          h('p', { class: 'small' }, `${className(app.c, cls.id, gender())} · ${app.c.stories[d.storyId!].title}`),
        )),
      h('h2', null, `Freie Punkte: ${left}`),
      h('p', { class: 'hint' }, 'Nicht verteilte Punkte bleiben erhalten und können später vergeben werden.'),
      STAT_KEYS.map(row),
    );
  };

  const start = () => {
    const run = createRun(app.c, { heroId: d.heroId!, name: d.name, classId: d.classId!, storyId: d.storyId!, freePoints: d.points, seed: newSeed() });
    app.startRun(run);
    app.show(introScreen);
  };

  render();
  return root;
}
