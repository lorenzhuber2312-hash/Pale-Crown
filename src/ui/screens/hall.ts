import { h } from '../dom.ts';
import type { App } from '../app.ts';
import { className, formatDate } from '../format.ts';
import { portraitCanvas, screenHeader } from './common.ts';
import { titleScreen } from './title.ts';

export function hallScreen(app: App): HTMLElement {
  const list = app.meta.hallOfFame;
  return h('div', { class: 'screen hall-screen' },
    screenHeader('Ruhmeshalle', () => app.show(titleScreen)),
    h('div', { class: 'scroll' },
      list.length === 0
        ? h('p', { class: 'hint center' }, 'Noch hat niemand hier einen Platz. Das ändert sich mit dem ersten Helden, der fällt.')
        : h('ol', { class: 'hall-list' }, list.map((e, i) =>
            h('li', { class: `hall-row panel ${e.victory ? 'victory' : ''}` },
              h('span', { class: 'hall-rank num' }, i + 1),
              portraitCanvas(app, e.heroId, 48),
              h('div', { class: 'hall-main' },
                h('div', { class: 'hall-name' }, e.name, h('span', { class: 'small' }, ` · ${className(app.c, e.classId, e.gender)} · St. ${e.level}`)),
                h('div', { class: 'small' }, e.victory ? `Sieg: ${app.c.stories[e.story]?.title ?? ''}` : e.cause),
                h('div', { class: 'small dim' }, formatDate(e.date)),
              ),
              h('span', { class: 'hall-score num' }, e.score),
            ))),
    ),
  );
}
