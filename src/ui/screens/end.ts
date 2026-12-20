import { button, h, paragraphs } from '../dom.ts';
import type { App } from '../app.ts';
import { heroClassName } from '../format.ts';
import { portraitCanvas } from './common.ts';
import { hallScreen } from './hall.ts';
import { newGameScreen } from './newGame.ts';
import { titleScreen } from './title.ts';

export function endScreen(app: App): HTMLElement {
  const run = app.run!;
  const rank = app.finishRun();
  const rankText = rank >= 0 ? `Platz ${rank + 1} in der Ruhmeshalle` : 'Nicht unter den besten zehn.';
  const victory = run.ended?.reason === 'victory';
  const ending = victory ? app.c.stories[run.story]?.endings.find((e) => e.id === run.ended?.ending) : undefined;
  const el = h('div', { class: `screen end-screen ${victory ? 'victory' : 'death'}` },
    h('div', { class: 'scroll' },
      h('div', { class: 'end-card panel' },
        portraitCanvas(app, run.hero.heroId, 8, victory ? 'gold' : 'ink', run.hero.equipment),
        h('h1', null, victory ? (ending?.title ?? 'Sieg') : `${run.hero.name} ist tot.`),
        h('p', { class: 'small' }, `${heroClassName(app.c, run.hero)} · Stufe ${run.hero.level} · ${run.day} Tage`),
        h('div', { class: 'end-text' }, paragraphs(victory ? (ending?.text ?? '') : run.ended?.cause ?? '')),
        h('p', { class: 'score' }, `${run.score} Punkte`),
        h('p', { class: rank >= 0 ? 'rank' : 'small' }, rankText),
      ),
    ),
    h('div', { class: 'bottom-actions stack' },
      button('Ruhmeshalle', () => app.show(hallScreen), 'btn'),
      button('Neuer Held', () => app.show(newGameScreen), 'btn btn-primary'),
      button('Hauptmenü', () => app.show(titleScreen), 'btn'),
    ),
  );
  app.abandonRun();
  return el;
}
