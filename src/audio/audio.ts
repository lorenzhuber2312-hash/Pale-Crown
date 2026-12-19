// Audio engine placeholder: the Web Audio synth arrives in stage 3. Settings are already applied here.
import type { Settings } from '../engine/save.ts';

let current: Settings | null = null;

export function applyAudioSettings(s: Settings): void {
  current = s;
}

export function audioSettings(): Settings | null {
  return current;
}
