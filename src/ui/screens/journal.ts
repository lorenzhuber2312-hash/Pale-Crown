import { h } from '../dom.ts';
import type { App } from '../app.ts';
import { screenHeader } from './common.ts';
import { gameScreen } from './game.ts';

export function journalScreen(app: App): HTMLElement {
  const run = app.run!;
  const entries = [...run.journal].reverse();
  return h('div', { class: 'screen journal-screen' },
    screenHeader('Tagebuch', () => app.show(gameScreen)),
    h('div', { class: 'scroll' },
      entries.length === 0
        ? h('p', { class: 'hint center' }, 'Noch keine Einträge.')
        : h('ul', { class: 'journal-list' }, entries.map((e) => h('li', { class: 'panel' }, h('span', { class: 'journal-day' }, `Tag ${e.day}`), h('p', null, e.text)))),
    ),
  );
}
