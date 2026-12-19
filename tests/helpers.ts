import { loadContent } from '../tools/lib/data.ts';
import { createRun } from '../src/engine/state.ts';
import { Session } from '../src/engine/session.ts';

export const content = loadContent().content;

export function newSession(seed = 42, classId = 'ranger', storyId = 'weidenmutter') {
  const run = createRun(content, { heroId: 'alwine', name: 'Alwine', classId, storyId, seed });
  return new Session(content, run);
}
