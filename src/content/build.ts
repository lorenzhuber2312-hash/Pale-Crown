// Turns parsed data files into a `Content` object. Pure (no fs), used by the Vite plugin, tools and tests.
import type { Content, GameEvent, StoryDef, StrandDef } from '../engine/types.ts';

export interface DataFile {
  /** path relative to data/, e.g. "events/moor.yaml" */
  path: string;
  data: unknown;
}

export interface BuildIssue {
  file: string;
  message: string;
}

type Table = 'classes' | 'items' | 'skills' | 'enemies' | 'regions' | 'companions' | 'heroes' | 'music';
const TABLES: Table[] = ['classes', 'items', 'skills', 'enemies', 'regions', 'companions', 'heroes', 'music'];

export function emptyContent(): Content {
  return {
    config: undefined as unknown as Content['config'],
    strings: {},
    classes: {},
    items: {},
    skills: {},
    enemies: {},
    regions: {},
    stories: {},
    strands: {},
    companions: {},
    heroes: {},
    events: {},
    music: {},
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function buildContent(files: DataFile[]): { content: Content; issues: BuildIssue[] } {
  const c = emptyContent();
  const issues: BuildIssue[] = [];
  const sources = new Map<string, string>();

  const put = <T extends { id: string }>(table: Record<string, T>, kind: string, item: T, file: string) => {
    if (!item || typeof item.id !== 'string' || !item.id) {
      issues.push({ file, message: `${kind} ohne gültige id: ${JSON.stringify(item).slice(0, 80)}` });
      return;
    }
    const key = `${kind}:${item.id}`;
    if (sources.has(key)) {
      issues.push({ file, message: `doppelte ${kind}-id "${item.id}" (schon in ${sources.get(key)})` });
      return;
    }
    sources.set(key, file);
    table[item.id] = item;
  };

  const addEvents = (list: unknown, file: string, extra: Partial<GameEvent>, defaultKind: GameEvent['kind']) => {
    if (list === undefined) return;
    if (!Array.isArray(list)) {
      issues.push({ file, message: 'Ereignisliste muss eine Liste sein' });
      return;
    }
    for (const raw of list) {
      if (!isObj(raw)) {
        issues.push({ file, message: 'Ereignis ist kein Objekt' });
        continue;
      }
      const ev = { kind: defaultKind, ...raw, ...extra, file } as GameEvent;
      put(c.events, 'event', ev, file);
    }
  };

  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const top = f.path.split('/')[0].replace(/\.(ya?ml|json)$/, '');
    const d = f.data;
    if (top === 'config') {
      c.config = d as Content['config'];
    } else if (top === 'strings') {
      if (isObj(d)) Object.assign(c.strings, d);
      else issues.push({ file: f.path, message: 'strings muss ein Objekt sein' });
    } else if ((TABLES as string[]).includes(top)) {
      if (!Array.isArray(d)) {
        issues.push({ file: f.path, message: `${top}: Datei muss eine Liste sein` });
        continue;
      }
      for (const item of d) put(c[top as Table] as Record<string, { id: string }>, top, item as { id: string }, f.path);
    } else if (top === 'events') {
      addEvents(d, f.path, {}, 'side');
    } else if (top === 'stories') {
      if (!isObj(d)) {
        issues.push({ file: f.path, message: 'Story-Datei muss ein Objekt sein' });
        continue;
      }
      const { stages, subEvents, ...meta } = d as Record<string, unknown>;
      const story = { ...meta, stageCount: Array.isArray(stages) ? stages.length : 0 } as StoryDef;
      put(c.stories, 'story', story, f.path);
      if (Array.isArray(stages)) {
        stages.forEach((st, i) => addEvents([st], f.path, { kind: 'stage', story: story.id, stage: i + 1 }, 'stage'));
      } else issues.push({ file: f.path, message: 'Story ohne stages-Liste' });
      addEvents(subEvents, f.path, { kind: 'sub', story: story.id }, 'sub');
    } else if (top === 'strands') {
      if (!isObj(d)) {
        issues.push({ file: f.path, message: 'Strang-Datei muss ein Objekt sein' });
        continue;
      }
      const { steps, subEvents, ...meta } = d as Record<string, unknown>;
      const ids = Array.isArray(steps) ? steps.map((s) => (isObj(s) ? String(s.id) : '')) : [];
      const strand = { ...meta, steps: ids } as StrandDef;
      put(c.strands, 'strand', strand, f.path);
      if (Array.isArray(steps)) {
        steps.forEach((st, i) => addEvents([st], f.path, { kind: 'strand', strand: strand.id, step: i }, 'strand'));
      } else issues.push({ file: f.path, message: 'Strang ohne steps-Liste' });
      addEvents(subEvents, f.path, { kind: 'sub' }, 'sub');
    } else {
      issues.push({ file: f.path, message: `unbekannter Datenbereich "${top}"` });
    }
  }
  if (!c.config) issues.push({ file: 'config.yaml', message: 'config.yaml fehlt' });
  return { content: c, issues };
}
