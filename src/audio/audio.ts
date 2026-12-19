// Chiptune synth on Web Audio: two pulse voices (12.5/25/50 % duty via PeriodicWave), triangle, noise.
// Music is data (data/music.yaml), scheduled with a lookahead timer. SFX are short parameterised blips.
import type { Settings } from '../engine/save.ts';
import type { SongDef, Wave } from '../engine/types.ts';

let current: Settings | null = null;
let ctx: AudioContext | null = null;
let master: GainNode;
let musicBus: GainNode;
let sfxBus: GainNode;
const waves: Partial<Record<Wave, PeriodicWave>> = {};
let noiseBuf: AudioBuffer;
let songs: Record<string, SongDef> = {};

export function setSongs(list: Record<string, SongDef>): void {
  songs = list;
}

export function audioSettings(): Settings | null {
  return current;
}

export function applyAudioSettings(s: Settings): void {
  current = s;
  if (!ctx) return;
  const now = ctx.currentTime;
  master.gain.setTargetAtTime(s.muted ? 0 : 1, now, 0.02);
  musicBus.gain.setTargetAtTime(s.musicVolume * 0.6, now, 0.02);
  sfxBus.gain.setTargetAtTime(s.sfxVolume * 0.8, now, 0.02);
}

function pulseWave(c: AudioContext, duty: number): PeriodicWave {
  const n = 64;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) imag[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
  return c.createPeriodicWave(real, imag);
}

/** Creates the AudioContext. Must be called from a user gesture (browsers block autoplay). */
export function unlockAudio(): void {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.connect(ctx.destination);
  musicBus = ctx.createGain();
  musicBus.connect(master);
  sfxBus = ctx.createGain();
  sfxBus.connect(master);
  waves.pulse12 = pulseWave(ctx, 0.125);
  waves.pulse25 = pulseWave(ctx, 0.25);
  waves.pulse50 = pulseWave(ctx, 0.5);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  if (current) applyAudioSettings(current);
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend();
    else void ctx.resume();
  });
  if (pendingSong) playMusic(pendingSong);
}

export function installAudioUnlock(): void {
  const h = () => unlockAudio();
  window.addEventListener('pointerdown', h, { capture: true });
  window.addEventListener('keydown', h, { capture: true });
}

const NOTE: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
export function noteFreq(token: string): number {
  const m = /^([A-G]#?)(\d)$/.exec(token);
  if (!m) return 0;
  const midi = 12 * (Number(m[2]) + 1) + NOTE[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// ---------------------------------------------------------------- voices

interface Tone {
  wave: Wave;
  freq: number;
  /** end frequency for sweeps */
  to?: number;
  dur: number;
  vol: number;
  attack?: number;
  release?: number;
  /** noise filter */
  filter?: BiquadFilterType;
  cutoff?: number;
  vibrato?: number;
}

function tone(t: number, o: Tone, bus: GainNode) {
  if (!ctx) return;
  const g = ctx.createGain();
  const a = o.attack ?? 0.004;
  const r = o.release ?? 0.04;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.vol, t + a);
  g.gain.setValueAtTime(o.vol, t + Math.max(a, o.dur - r));
  g.gain.linearRampToValueAtTime(0, t + o.dur);
  let src: AudioScheduledSourceNode;
  if (o.wave === 'noise') {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    n.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.filter ?? 'highpass';
    f.frequency.setValueAtTime(o.cutoff ?? 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    n.connect(f).connect(g);
    src = n;
  } else {
    const osc = ctx.createOscillator();
    if (o.wave === 'triangle') osc.type = 'triangle';
    else osc.setPeriodicWave(waves[o.wave]!);
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    if (o.vibrato) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = 7;
      lg.gain.value = o.vibrato;
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + o.dur + 0.05);
    }
    osc.connect(g);
    src = osc;
  }
  g.connect(bus);
  src.start(t);
  src.stop(t + o.dur + 0.05);
}

function drum(t: number, kind: string, vol: number, bus: GainNode) {
  if (kind === 'k') {
    tone(t, { wave: 'triangle', freq: 150, to: 45, dur: 0.14, vol: vol * 3 }, bus);
    tone(t, { wave: 'noise', freq: 0, filter: 'lowpass', cutoff: 600, dur: 0.05, vol: vol * 1.5 }, bus);
  } else if (kind === 's') tone(t, { wave: 'noise', freq: 0, filter: 'bandpass', cutoff: 1800, dur: 0.12, vol: vol * 2.2 }, bus);
  else if (kind === 'h') tone(t, { wave: 'noise', freq: 0, filter: 'highpass', cutoff: 7000, dur: 0.035, vol: vol * 1.2, release: 0.02 }, bus);
}

// ---------------------------------------------------------------- music scheduler

interface Playing {
  id: string;
  song: SongDef;
  chans: string[][];
  step: number;
  next: number;
  timer: number;
  gain: GainNode;
}

let playing: Playing | null = null;
let pendingSong: string | null = null;
const LOOKAHEAD = 0.15;

export function currentSong(): string | null {
  return playing?.id ?? pendingSong;
}

export function playMusic(id: string | null): void {
  if (playing?.id === id) return;
  stopMusic();
  pendingSong = id;
  if (!id || !ctx) return;
  const song = songs[id];
  if (!song) return;
  const gain = ctx.createGain();
  gain.connect(musicBus);
  gain.gain.setValueAtTime(0, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.4);
  const chans = song.channels.map((c) => c.notes.split(/\s+/).filter((t) => t && t !== '|'));
  const p: Playing = { id, song, chans, step: 0, next: ctx.currentTime + 0.08, timer: 0, gain };
  p.timer = window.setInterval(() => schedule(p), 30);
  playing = p;
  schedule(p);
}

export function stopMusic(fade = 0.3): void {
  pendingSong = null;
  if (!playing || !ctx) return;
  const p = playing;
  window.clearInterval(p.timer);
  p.gain.gain.cancelScheduledValues(ctx.currentTime);
  p.gain.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
  window.setTimeout(() => p.gain.disconnect(), fade * 1000 + 600);
  playing = null;
}

function schedule(p: Playing) {
  if (!ctx) return;
  const stepDur = 60 / p.song.tempo / (p.song.division ?? 4);
  const longest = Math.max(...p.chans.map((c) => c.length));
  while (p.next < ctx.currentTime + LOOKAHEAD) {
    if (p.song.loop === false && p.step >= longest) {
      window.clearInterval(p.timer);
      return;
    }
    p.song.channels.forEach((ch, i) => {
      const toks = p.chans[i];
      if (!toks.length) return;
      const idx = p.step % toks.length;
      if (p.song.loop === false && p.step >= toks.length) return;
      const tok = toks[idx];
      const vol = ch.volume ?? 0.2;
      if (ch.wave === 'noise') {
        if (tok !== '.' && tok !== '-') drumTo(p, p.next, tok, vol);
        return;
      }
      if (tok === '.' || tok === '-') return;
      let len = 1;
      while (len < toks.length && toks[(idx + len) % toks.length] === '-') len++;
      toneTo(p, p.next, { wave: ch.wave, freq: noteFreq(tok), dur: len * stepDur * 0.95, vol, release: Math.min(0.06, stepDur * 0.4) });
    });
    p.step++;
    p.next += stepDur;
  }
}

function toneTo(p: Playing, t: number, o: Tone) {
  tone(t, o, p.gain);
}
function drumTo(p: Playing, t: number, kind: string, vol: number) {
  drum(t, kind, vol, p.gain);
}

// ---------------------------------------------------------------- sound effects

export type Sfx = 'slash' | 'hit' | 'hurt' | 'block' | 'perfect' | 'spell' | 'coin' | 'menu' | 'miss' | 'death' | 'levelup' | 'cue' | 'bow' | 'heal' | 'flee' | 'enemyDown';

export function sfx(name: Sfx): void {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.005;
  const T = (o: Tone, dt = 0) => tone(t + dt, o, sfxBus);
  switch (name) {
    case 'slash':
      T({ wave: 'noise', freq: 0, filter: 'bandpass', cutoff: 5000, to: 600, dur: 0.14, vol: 0.5 });
      break;
    case 'hit':
      T({ wave: 'noise', freq: 0, filter: 'lowpass', cutoff: 2500, to: 300, dur: 0.12, vol: 0.6 });
      T({ wave: 'pulse50', freq: 220, to: 70, dur: 0.12, vol: 0.25 });
      break;
    case 'hurt':
      T({ wave: 'pulse25', freq: 300, to: 90, dur: 0.22, vol: 0.3 });
      T({ wave: 'noise', freq: 0, filter: 'lowpass', cutoff: 1500, dur: 0.15, vol: 0.4 });
      break;
    case 'block':
      T({ wave: 'pulse12', freq: 1320, dur: 0.06, vol: 0.25 });
      T({ wave: 'pulse12', freq: 1760, dur: 0.1, vol: 0.18 }, 0.02);
      T({ wave: 'noise', freq: 0, filter: 'highpass', cutoff: 3000, dur: 0.06, vol: 0.3 });
      break;
    case 'perfect':
      ['E6', 'B6', 'E7'].forEach((n, i) => T({ wave: 'pulse25', freq: noteFreq(n), dur: 0.07, vol: 0.2 }, i * 0.045));
      break;
    case 'spell':
      T({ wave: 'triangle', freq: 300, to: 1200, dur: 0.35, vol: 0.4, vibrato: 25 });
      T({ wave: 'pulse12', freq: 600, to: 2400, dur: 0.3, vol: 0.08 }, 0.05);
      break;
    case 'coin':
      T({ wave: 'pulse25', freq: noteFreq('B5'), dur: 0.07, vol: 0.2 });
      T({ wave: 'pulse25', freq: noteFreq('E6'), dur: 0.22, vol: 0.2 }, 0.07);
      break;
    case 'menu':
      T({ wave: 'pulse25', freq: noteFreq('A5'), dur: 0.04, vol: 0.12 });
      break;
    case 'cue':
      T({ wave: 'pulse12', freq: noteFreq('E5'), dur: 0.05, vol: 0.12 });
      break;
    case 'miss':
      T({ wave: 'triangle', freq: 180, to: 90, dur: 0.15, vol: 0.4 });
      break;
    case 'bow':
      T({ wave: 'triangle', freq: 900, to: 200, dur: 0.12, vol: 0.4 });
      T({ wave: 'noise', freq: 0, filter: 'highpass', cutoff: 4000, dur: 0.18, vol: 0.15 }, 0.03);
      break;
    case 'heal':
      ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => T({ wave: 'triangle', freq: noteFreq(n), dur: 0.12, vol: 0.3 }, i * 0.07));
      break;
    case 'flee':
      T({ wave: 'noise', freq: 0, filter: 'bandpass', cutoff: 800, to: 4000, dur: 0.3, vol: 0.3 });
      break;
    case 'enemyDown':
      T({ wave: 'pulse50', freq: 400, to: 60, dur: 0.4, vol: 0.2 });
      T({ wave: 'noise', freq: 0, filter: 'lowpass', cutoff: 1200, to: 100, dur: 0.4, vol: 0.3 });
      break;
    case 'death':
      ['A3', 'F3', 'D3', 'A2'].forEach((n, i) => T({ wave: 'pulse25', freq: noteFreq(n), dur: 0.25, vol: 0.25 }, i * 0.22));
      break;
    case 'levelup':
      ['C5', 'E5', 'G5', 'C6', 'G5', 'C6'].forEach((n, i) => T({ wave: 'pulse25', freq: noteFreq(n), dur: 0.09, vol: 0.2 }, i * 0.08));
      break;
  }
}
