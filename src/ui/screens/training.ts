// "Abwehr üben": a harmless fight against the training shade, using a copy of the current hero (or a stand-in).
import type { App } from '../app.ts';
import type { RunState } from '../../engine/types.ts';
import { createRun } from '../../engine/state.ts';
import { newSeed } from '../../engine/rng.ts';
import { battleScreen } from './battle.ts';

export const TRAINING_ENEMY = 'training_shade';

function trainingRun(app: App): RunState {
  if (app.session && !app.session.run.ended) return structuredClone(app.session.run);
  const c = app.c;
  const story = Object.values(c.stories).find((s) => s.stageCount > 0) ?? Object.values(c.stories)[0];
  const heroId = Object.keys(c.heroes)[0];
  return createRun(c, { heroId, name: c.heroes[heroId].name, classId: Object.keys(c.classes)[0], storyId: story.id, seed: newSeed() });
}

export function trainingScreen(back: (app: App) => HTMLElement) {
  return (app: App): HTMLElement => {
    const run = trainingRun(app);
    return battleScreen(app, run, { enemies: [TRAINING_ENEMY], training: true, onDone: () => app.show(back) });
  };
}
