import { button, h, paragraphs } from '../dom.ts';
import type { App } from '../app.ts';
import { createPixelView } from '../../render/pixelCanvas.ts';
import { drawScene, SCENE_H, SCENE_W } from '../../render/scenes.ts';
import { gameScreen } from './game.ts';
import { TIMES } from '../../engine/types.ts';

export function introScreen(app: App): HTMLElement {
  const run = app.run!;
  const story = app.c.stories[run.story];
  const region = app.c.regions[run.region];
  const view = createPixelView(SCENE_W, SCENE_H, 'scene');
  drawScene(view.ctx, { scene: region.scene, time: TIMES[run.time], weather: run.weather, seed: story.id });
  requestAnimationFrame(() => view.fit(Math.min(window.innerWidth, 560)));
  return h('div', { class: 'screen intro-screen' },
    h('div', { class: 'scene-stage' }, view.canvas),
    h('div', { class: 'scroll' },
      h('article', { class: 'event-card panel' },
        h('h1', { class: 'event-title' }, story.title),
        h('div', { class: 'event-text' }, paragraphs(story.intro.text), paragraphs(story.intro.byClass[run.hero.classId])),
      ),
    ),
    h('div', { class: 'bottom-actions' }, button('Aufbrechen', () => app.show(gameScreen), 'btn btn-primary')),
  );
}
