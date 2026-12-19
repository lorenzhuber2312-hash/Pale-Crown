import { describe, expect, it } from 'vitest';
import { buildContent } from '../src/content/build.ts';
import { validateContent } from '../src/content/validate.ts';
import { loadContent } from '../tools/lib/data.ts';

const base = loadContent().files.filter((f) => !f.path.startsWith('events/') && !f.path.startsWith('stories/'));

function findings(events: unknown[]) {
  const { content, issues } = buildContent([...base, { path: 'events/test.yaml', data: events }]);
  expect(issues).toEqual([]);
  return validateContent(content).filter((f) => f.file === 'events/test.yaml');
}
const errors = (events: unknown[]) => findings(events).filter((f) => f.level === 'error').map((f) => f.message);

const ok = { id: 'ok_event', title: 'Titel', text: 'Text.', options: [{ text: 'Weiter.' }, { text: 'Anders.' }] };

describe('content validator', () => {
  it('real data has no errors', () => {
    const { content, issues } = loadContent();
    expect(issues).toEqual([]);
    expect(validateContent(content).filter((f) => f.level === 'error')).toEqual([]);
  });

  it('accepts a minimal event', () => {
    expect(errors([ok])).toEqual([]);
  });

  it('reports missing references', () => {
    const msgs = errors([{ ...ok, options: [{ text: 'A', result: { effects: [{ item: 'no_such_item' }, { combat: { enemies: ['ghost'] } }] } }, { text: 'B' }] }]);
    expect(msgs.some((m) => m.includes('no_such_item'))).toBe(true);
    expect(msgs.some((m) => m.includes('ghost'))).toBe(true);
  });

  it('reports flags that are never set (impossible condition)', () => {
    const msgs = errors([{ ...ok, when: { flags: ['never_set'] } }]);
    expect(msgs.some((m) => m.includes('never_set'))).toBe(true);
  });

  it('reports events without a free exit', () => {
    const msgs = errors([{ ...ok, options: [{ text: 'A', requires: { stats: { cha: 12 } } }, { text: 'B', when: { class: ['mage'] } }] }]);
    expect(msgs.some((m) => m.includes('festsitzen'))).toBe(true);
  });

  it('reports checks without failure branch and typos in keys', () => {
    const msgs = errors([{ ...ok, options: [{ text: 'A', check: { stat: 'cha', difficulty: 10 }, sucess: {} }, { text: 'B' }] }]);
    expect(msgs.some((m) => m.includes('success-Ausgang'))).toBe(true);
    expect(msgs.some((m) => m.includes('"sucess"'))).toBe(true);
  });

  it('reports next-loops that never end', () => {
    const msgs = errors([
      { ...ok, id: 'loop_a', kind: 'sub', options: [{ text: 'A', result: { next: 'loop_b' } }] },
      { ...ok, id: 'loop_b', kind: 'sub', options: [{ text: 'B', result: { next: 'loop_a' } }] },
    ]);
    expect(msgs.filter((m) => m.includes('im Kreis')).length).toBe(2);
  });

  it('reports unreachable stat requirements and bad enums', () => {
    const msgs = errors([{ ...ok, when: { time: ['midnight'] }, options: [{ text: 'A', requires: { stats: { str: 99 } } }, { text: 'B' }] }]);
    expect(msgs.some((m) => m.includes('midnight'))).toBe(true);
    expect(msgs.some((m) => m.includes('unerreichbar'))).toBe(true);
  });
});
