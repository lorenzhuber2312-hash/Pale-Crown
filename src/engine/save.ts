// Save format: run state (current hero) + meta state (settings, hall of fame, bestiary, achievements).
// Serialised as JSON with a checksum to detect damaged files. Not meant as anti-cheat.
import type { RunState } from './types.ts';
import type { DefenseDifficulty } from './stats.ts';
import { SAVE_VERSION } from './state.ts';

export interface Settings {
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
  defenseDifficulty: DefenseDifficulty;
  /** touch latency compensation in ms (added to input timestamps' expected time) */
  inputOffset: number;
  vibration: boolean;
}

export interface HallOfFameEntry {
  heroId: string;
  name: string;
  classId: string;
  gender: 'm' | 'f';
  level: number;
  score: number;
  cause: string;
  victory: boolean;
  story: string;
  date: string;
}

export interface MetaState {
  version: number;
  settings: Settings;
  hallOfFame: HallOfFameEntry[];
  /** enemy id -> times defeated over all runs */
  bestiary: Record<string, number>;
  achievements: string[];
  runsStarted: number;
}

export const DEFAULT_SETTINGS: Settings = {
  musicVolume: 0.6,
  sfxVolume: 0.8,
  muted: false,
  defenseDifficulty: 'normal',
  inputOffset: 0,
  vibration: true,
};

export function newMeta(): MetaState {
  return { version: SAVE_VERSION, settings: { ...DEFAULT_SETTINGS }, hallOfFame: [], bestiary: {}, achievements: [], runsStarted: 0 };
}

export const HALL_SIZE = 10;

export function addToHallOfFame(meta: MetaState, entry: HallOfFameEntry): number {
  meta.hallOfFame.push(entry);
  meta.hallOfFame.sort((a, b) => b.score - a.score);
  meta.hallOfFame = meta.hallOfFame.slice(0, HALL_SIZE);
  return meta.hallOfFame.indexOf(entry);
}

export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const SAVE_FORMAT = 'pale-crown-save';

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  exportedAt: string;
  checksum: string;
  run: RunState | null;
  meta: MetaState;
}

export function serializeSave(run: RunState | null, meta: MetaState): string {
  const body = JSON.stringify({ run, meta });
  const file: SaveFile = { format: SAVE_FORMAT, version: SAVE_VERSION, exportedAt: new Date().toISOString(), checksum: fnv1a(body), run, meta };
  return JSON.stringify(file, null, 1);
}

export class SaveError extends Error {}

/** Parses an exported save file. Throws SaveError with a German message when the file is unusable. */
export function parseSave(text: string): { run: RunState | null; meta: MetaState } {
  let file: SaveFile;
  try {
    file = JSON.parse(text);
  } catch {
    throw new SaveError('Die Datei ist kein gültiger Spielstand (kein JSON).');
  }
  if (!file || file.format !== SAVE_FORMAT) throw new SaveError('Die Datei ist kein Spielstand der Bleichen Krone.');
  if (typeof file.version !== 'number' || file.version > SAVE_VERSION) throw new SaveError('Der Spielstand stammt aus einer neueren Version des Spiels.');
  if (fnv1a(JSON.stringify({ run: file.run, meta: file.meta })) !== file.checksum) throw new SaveError('Der Spielstand ist beschädigt (Prüfsumme stimmt nicht).');
  if (!file.meta || !Array.isArray(file.meta.hallOfFame)) throw new SaveError('Im Spielstand fehlen die Metadaten.');
  return { run: migrateRun(file.run), meta: migrateMeta(file.meta) };
}

export function migrateMeta(meta: MetaState): MetaState {
  const base = newMeta();
  return { ...base, ...meta, settings: { ...base.settings, ...meta.settings } };
}

export function migrateRun(run: RunState | null): RunState | null {
  if (!run) return null;
  // future: transform older versions here
  return run;
}
