// The public sound API and the rules of DESIGN.md 5.4.
import { clockSeed, mulberry32, type Rng } from '../chess/rng';
import {
  DEFAULT_VOLUME,
  audioState,
  audioTouched,
  onAudioStart,
  playableGraph,
  setSfxLevel,
  type AudioGraph,
} from './context';
import { playNote, playStrike, scaleStrike, soundEvents, type SoundEvent } from './recipes';
import type { PlayOptions, SoundName } from './types';

export { audioState, unlockAudio } from './context';
export type { AudioStatus } from './context';

/** While the coach speaks, sounds play at this share of the volume. */
const DUCKED = 0.35;
/** At most this many strikes may start within STRIKE_WINDOW_MS. Extras are dropped. */
const STRIKE_LIMIT = 4;
const STRIKE_WINDOW_MS = 100;
/** Each strike shifts its pitch by up to 3% and its gain by up to 8%. */
const PITCH_SHIFT = 0.03;
const GAIN_SHIFT = 0.08;
/** Sounds start this far (s) ahead of the audio clock, so no attack is cut short. */
const LEAD = 0.01;
/**
 * A DynamicsCompressorNode starts 8 dB down and reaches its steady makeup gain over its 120 ms
 * release (measured in Chromium and WebKit). The first sounds of a new context wait until 0.1 s,
 * when it is within 0.3 dB, so the first touch is not quieter than the rest.
 */
const COMPRESSOR_SETTLED = 0.1;
/** A click reads the noise buffer from a random point in its first 0.9 s. */
const NOISE_SPAN = 0.9;
/** Sounds asked for during the first touch wait this long (ms) for the context to start. */
const HOLD_MS = 500;
const HOLD_MAX = 8;

interface Voice {
  at: number;
  play: (graph: AudioGraph, t: number) => void;
}

let volume = DEFAULT_VOLUME;
let muted = false;
let ducked = false;
let micOpen = false;
let rng: Rng = mulberry32(clockSeed());
let audioLog: string[] | null = null;
/** performance.now() times at which admitted strikes start (or will start). */
let strikeStarts: number[] = [];
let held: { voices: Voice[]; askedAt: number }[] = [];

onAudioStart(playHeld);

/**
 * Play one sound of DESIGN.md 5.3. `opts.piece` sets the strike pitch of clack, thud, tok and rock.
 * Nothing plays before the first touch or while the microphone is open. Never throws.
 */
export function playSound(name: SoundName, opts?: PlayOptions): void {
  try {
    if (!audioTouched() || silent()) return;
    const voices = admit(soundEvents(name, opts?.piece));
    if (voices.length === 0) return;
    const graph = playableGraph();
    if (graph) schedule(graph, voices, 0);
    else if (audioState() === 'none') hold(voices);
    audioLog?.push(name);
  } catch {
    // A sound is never worth an error.
  }
}

/** The user's volume, 0 to 1 (default 0.8). */
export function setVolume(value: number): void {
  if (!Number.isFinite(value)) return;
  volume = Math.min(1, Math.max(0, value));
  applyLevel();
}

export function setMuted(on: boolean): void {
  muted = on;
  applyLevel();
}

/** True while the coach speaks: sounds drop to 35%. */
export function setDucked(on: boolean): void {
  ducked = on;
  applyLevel();
}

/** True while the microphone is open: nothing plays, and ringing sounds fade out. */
export function setMicOpen(open: boolean): void {
  micOpen = open;
  if (open) held = [];
  applyLevel();
}

/** Seed the generator behind each strike's small pitch and gain shift. */
export function setSoundSeed(seed: number): void {
  rng = mulberry32(seed);
}

/**
 * Test mode: push the name of every sound played after the first touch onto `log`
 * (window.__sct.audioLog). Null stops logging.
 */
export function setAudioLog(log: string[] | null): void {
  audioLog = log;
}

function silent(): boolean {
  return micOpen || muted || volume <= 0;
}

function applyLevel(): void {
  setSfxLevel(muted || micOpen ? 0 : volume * (ducked ? DUCKED : 1));
}

function shift(spread: number): number {
  return 1 + (rng() * 2 - 1) * spread;
}

/** Turn a sound's parts into voices, dropping strikes the limiter refuses and varying the rest. */
function admit(events: SoundEvent[]): Voice[] {
  const now = performance.now();
  strikeStarts = strikeStarts.filter((start) => start > now - STRIKE_WINDOW_MS);
  const voices: Voice[] = [];
  for (const event of events) {
    if (event.kind === 'note') {
      const note = event.note;
      voices.push({ at: event.at, play: (g, t) => playNote(g.ctx, g.sfx, t, note) });
      continue;
    }
    const start = now + event.at * 1000;
    if (!roomForStrike(start)) continue;
    strikeStarts.push(start);
    const gain = shift(GAIN_SHIFT);
    const pitch = shift(PITCH_SHIFT);
    const strike = scaleStrike(event.strike, gain, pitch);
    const noiseOffset = rng() * NOISE_SPAN;
    voices.push({ at: event.at, play: (g, t) => playStrike(g.ctx, g.sfx, g.noise, t, strike, noiseOffset) });
  }
  return voices;
}

/** True when a strike starting at `start` keeps every 100 ms window at 4 strikes or fewer. */
function roomForStrike(start: number): boolean {
  // The busiest window that holds `start` begins at `start` or at an earlier strike less than 100 ms before it.
  const windowStarts = [start, ...strikeStarts.filter((s) => s > start - STRIKE_WINDOW_MS && s <= start)];
  return windowStarts.every(
    (from) => strikeStarts.filter((s) => s >= from && s < from + STRIKE_WINDOW_MS).length < STRIKE_LIMIT,
  );
}

function schedule(graph: AudioGraph, voices: Voice[], late: number): void {
  const t0 = Math.max(graph.ctx.currentTime + LEAD, COMPRESSOR_SETTLED);
  for (const voice of voices) voice.play(graph, t0 + Math.max(0, voice.at - late));
}

/** The first touch can come before the browser lets audio start. Keep what it asked for briefly. */
function hold(voices: Voice[]): void {
  held.push({ voices, askedAt: performance.now() });
  if (held.length > HOLD_MAX) held.shift();
}

function playHeld(): void {
  if (held.length === 0) return;
  const waiting = held;
  held = [];
  const graph = playableGraph();
  if (!graph || silent()) return;
  const now = performance.now();
  for (const { voices, askedAt } of waiting) {
    const late = now - askedAt;
    if (late <= HOLD_MS) schedule(graph, voices, late / 1000);
  }
}
