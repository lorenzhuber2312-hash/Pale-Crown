import { button, h } from '../dom.ts';
import type { App } from '../app.ts';
import { createPixelView } from '../../render/pixelCanvas.ts';
import { drawScene, SCENE_H, SCENE_W } from '../../render/scenes.ts';
import { newGameScreen } from './newGame.ts';
import { gameScreen } from './game.ts';
import { hallScreen } from './hall.ts';
import { settingsScreen } from './settings.ts';
import { heroClassName } from '../format.ts';

export function titleScreen(app: App): HTMLElement {
  const view = createPixelView(SCENE_W, SCENE_H, 'title-art');
  drawScene(view.ctx, { scene: 'ashland', time: 'evening', weather: 'clear', seed: 'title' });
  requestAnimationFrame(() => view.fit(Math.min(window.innerWidth, 560)));

  const run = app.run;
  return h('div', { class: 'screen title-screen' },
    h('div', { class: 'title-top' },
      h('div', { class: 'scene-stage' }, view.canvas),
      h('h1', { class: 'game-title' }, app.c.strings['game.title']),
      h('p', { class: 'subtitle' }, app.c.strings['game.subtitle']),
    ),
    h('nav', { class: 'menu' },
      run && button(
        [h('span', null, 'Fortsetzen'), h('small', null, `${run.hero.name}, ${heroClassName(app.c, run.hero)} · Stufe ${run.hero.level} · Tag ${run.day}`)],
        () => app.show(gameScreen), 'btn btn-primary btn-tall'),
      button('Neues Spiel', () => app.show(newGameScreen), run ? 'btn' : 'btn btn-primary'),
      button('Ruhmeshalle', () => app.show(hallScreen)),
      button('Einstellungen', () => app.show(settingsScreen)),
    ),
    h('footer', { class: 'version' }, `Version ${__APP_VERSION__}`),
  );
}
