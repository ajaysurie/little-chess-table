// Every sound of DESIGN.md 5.2 and 5.3: the recipes as data, and the two building blocks
// (wood strike, marimba note) that turn them into short-lived Web Audio nodes.
import type { PieceSymbol } from '../chess/types';
import type { SoundName } from './types';

/** Every envelope starts and ends here, because an exponential ramp cannot reach zero. */
export const FLOOR = 0.0001;

/** The f0 of a strike for each piece. Heavier pieces sound lower. */
export const PIECE_PITCH: Readonly<Record<PieceSymbol, number>> = {
  p: 392,
  n: 349,
  b: 349,
  r: 311,
  q: 294,
  k: 262,
};

/** Noise through a filter: the contact click of wood on wood. */
export interface ClickSpec {
  filter: 'bandpass' | 'lowpass';
  freq: number;
  /** The filter keeps its default Q of 1 when a recipe gives none. */
  q?: number;
  peak: number;
  decay: number;
}

/** The three ringing modes of a wooden bar, built on f0. */
export interface BodySpec {
  f0: number;
  gain: number;
  decay: number;
}

/** The low thump of the table, a sine that may glide from `from` to `to` Hz. */
export interface TableSpec {
  from: number;
  to: number;
  peak: number;
  decay: number;
}

/** A sine gliding from `from` to `to` Hz over `time` seconds (the pickup's lift). */
export interface GlideSpec {
  from: number;
  to: number;
  time: number;
  peak: number;
  decay: number;
}

/** One wood strike. Every part is optional: `tray` is a click alone. */
export interface StrikeSpec {
  click?: ClickSpec;
  body?: BodySpec;
  table?: TableSpec;
  glide?: GlideSpec;
}

/** One marimba note: the peak and decay belong to its fundamental. */
export interface NoteSpec {
  freq: number;
  peak: number;
  decay: number;
}

/** One part of a sound, `at` seconds after the sound starts. */
export type SoundEvent =
  | { kind: 'strike'; at: number; strike: StrikeSpec }
  | { kind: 'note'; at: number; note: NoteSpec };

const CLICK_ATTACK = 0.001;
const TABLE_ATTACK = 0.002;
// The spec gives no attack for the body, the pickup glide or the upper marimba partials.
// These are short enough to keep a strike crisp and long enough never to click.
const BODY_ATTACK = 0.002;
const GLIDE_ATTACK = 0.003;
const NOTE_ATTACK = 0.004;
/** A source stops this long after its envelope reaches the floor. */
const TAIL = 0.02;

/** The modes of a free wooden bar: frequency, gain and decay as multiples of the fundamental's. */
const BODY_MODES = [
  { ratio: 1, gain: 1, decay: 1 },
  { ratio: 2.76, gain: 0.42, decay: 0.6 },
  { ratio: 5.4, gain: 0.16, decay: 0.35 },
] as const;
/** The lowest mode starts 6% sharp and settles in 30 ms. */
const BODY_SHARP = 1.06;
const BODY_SETTLE = 0.03;
const TABLE_HZ = 110;

/** The 1 : 4 : 10 partials of a tuned rosewood bar. A null decay is the note's own. */
const MARIMBA_PARTIALS = [
  { ratio: 1, gain: 1, decay: null },
  { ratio: 4, gain: 0.25, decay: 0.22 },
  { ratio: 10, gain: 0.06, decay: 0.06 },
] as const;
const MARIMBA_DECAY = 0.9;
const MARIMBA_LOWPASS = 6000;

const D4 = 293.66;
const FS4 = 369.99;
const G4 = 392;
const A4 = 440;
const D5 = 587.33;
const E5 = 659.25;
const FS5 = 739.99;
const A5 = 880;
const D6 = 1174.66;
const FS6 = 1479.98;

/** The body gain of a full clack. A strike "with gain g" is a clack scaled so its body peaks at g. */
const CLACK_BODY_GAIN = 0.3;

function clack(f0: number): StrikeSpec {
  return {
    click: { filter: 'bandpass', freq: 3200, q: 1.1, peak: 0.2, decay: 0.014 },
    body: { f0, gain: CLACK_BODY_GAIN, decay: 0.085 },
    table: { from: TABLE_HZ, to: TABLE_HZ, peak: 0.1, decay: 0.07 },
  };
}

function thud(f0: number): StrikeSpec {
  return {
    click: { filter: 'lowpass', freq: 900, peak: 0.16, decay: 0.03 },
    body: { f0: 0.6 * f0, gain: 0.34, decay: 0.13 },
    table: { from: 95, to: 70, peak: 0.22, decay: 0.15 },
  };
}

const PICKUP: StrikeSpec = {
  click: { filter: 'bandpass', freq: 2400, q: 0.8, peak: 0.05, decay: 0.035 },
  glide: { from: 520, to: 640, time: 0.04, peak: 0.025, decay: 0.05 },
};

const TRAY: StrikeSpec = {
  click: { filter: 'bandpass', freq: 1800, peak: 0.05, decay: 0.02 },
};

/**
 * The same strike, louder or softer by `gain` and higher or lower by `pitch`.
 * Pitch moves the wood (body, click centre, pickup glide), never the table's thump.
 */
export function scaleStrike(s: StrikeSpec, gain: number, pitch = 1): StrikeSpec {
  return {
    click: s.click && { ...s.click, freq: s.click.freq * pitch, peak: s.click.peak * gain },
    body: s.body && { ...s.body, f0: s.body.f0 * pitch, gain: s.body.gain * gain },
    table: s.table && { ...s.table, peak: s.table.peak * gain },
    glide: s.glide && {
      ...s.glide,
      from: s.glide.from * pitch,
      to: s.glide.to * pitch,
      peak: s.glide.peak * gain,
    },
  };
}

function strikeWithGain(f0: number, bodyGain: number): StrikeSpec {
  return scaleStrike(clack(f0), bodyGain / CLACK_BODY_GAIN);
}

function withBodyDecay(s: StrikeSpec, decay: number): StrikeSpec {
  return { ...s, body: s.body && { ...s.body, decay } };
}

function strike(at: number, s: StrikeSpec): SoundEvent {
  return { kind: 'strike', at, strike: s };
}

function note(at: number, freq: number, peak: number, decay = MARIMBA_DECAY): SoundEvent {
  return { kind: 'note', at, note: { freq, peak, decay } };
}

/** [start, body gain] of each strike. */
const ROCK: readonly (readonly [number, number])[] = [
  [0, 0.16],
  [0.12, 0.11],
  [0.23, 0.07],
  [0.33, 0.04],
];
const TIP: readonly (readonly [number, number])[] = [
  [0, 0.2],
  [0.26, 0.12],
  [0.42, 0.06],
];

/** DESIGN.md 5.3, one entry per sound. `f0` is the moving piece's pitch where a sound uses one. */
const RECIPES: Record<SoundName, (f0: number) => SoundEvent[]> = {
  pickup: () => [strike(0, PICKUP)],
  clack: (f0) => [strike(0, clack(f0))],
  thud: (f0) => [strike(0, thud(f0)), strike(0.11, scaleStrike(clack(f0), 0.6))],
  tok: (f0) => [strike(0, scaleStrike(clack(f0), 0.45, 0.9))],
  tray: () => [strike(0, TRAY)],
  rock: (f0) => ROCK.map(([at, gain]) => strike(at, withBodyDecay(strikeWithGain(f0, gain), 0.04))),
  knock: () => [strike(0, scaleStrike(clack(330), 0.5)), strike(0.15, scaleStrike(clack(392), 0.5))],
  nod: () => [note(0, G4, 0.08)],
  chime: () => [note(0, D5, 0.16), note(0.11, FS5, 0.16), note(0.22, A5, 0.16), note(0.33, D6, 0.09)],
  'listen-on': () => [note(0, E5, 0.09), note(0.09, A5, 0.09)],
  'listen-off': () => [note(0, A5, 0.07), note(0.09, E5, 0.07)],
  // The spec gives no peaks for `win`. The rising triad matches the chime's loudness and the two
  // high notes sit lower, as the chime's top note does, so the ending sparkles without getting loud.
  win: () => [
    note(0, D5, 0.15),
    note(0.14, FS5, 0.15),
    note(0.28, A5, 0.15),
    note(0.42, D6, 0.11),
    note(0.7, FS6, 0.09, 1.6),
  ],
  end: () => [note(0, A4, 0.12), note(0.22, FS4, 0.12), note(0.44, D4, 0.12)],
  tip: () => TIP.map(([at, gain]) => strike(at, strikeWithGain(196, gain))),
  press: () => [strike(0, withBodyDecay(scaleStrike(clack(440), 0.3), 0.04))],
  reset: () =>
    Array.from({ length: 8 }, (_, i) => strike((0.52 * i) / 7, scaleStrike(clack(PIECE_PITCH.p), 0.35))),
};

/** Every sound name, in the order of DESIGN.md 5.3. */
export const SOUND_NAMES = Object.keys(RECIPES) as SoundName[];

/** The parts of a sound. A missing or unknown piece strikes at pawn pitch. */
export function soundEvents(name: SoundName, piece?: PieceSymbol): SoundEvent[] {
  if (!Object.hasOwn(RECIPES, name)) return [];
  const f0 = piece !== undefined && Object.hasOwn(PIECE_PITCH, piece) ? PIECE_PITCH[piece] : PIECE_PITCH.p;
  return RECIPES[name](f0);
}

/** The nodes one strike or note made, so they can be let go once every source has ended. */
interface Parts {
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

interface SineSpec {
  from: number;
  to: number;
  /** seconds to glide from `from` to `to` */
  slide: number;
  peak: number;
  attack: number;
  decay: number;
}

/** Start at the floor, rise exponentially to the peak, fall exponentially back. Returns the end time. */
function envelope(param: AudioParam, t: number, peak: number, attack: number, decay: number): number {
  param.setValueAtTime(FLOOR, t);
  param.exponentialRampToValueAtTime(Math.max(peak, FLOOR), t + attack);
  param.exponentialRampToValueAtTime(FLOOR, t + attack + decay);
  return t + attack + decay;
}

function sine(ctx: BaseAudioContext, out: AudioNode, parts: Parts, t: number, s: SineSpec): void {
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(s.from, t);
  if (s.to !== s.from) osc.frequency.exponentialRampToValueAtTime(s.to, t + s.slide);
  const amp = ctx.createGain();
  const end = envelope(amp.gain, t, s.peak, s.attack, s.decay);
  osc.connect(amp).connect(out);
  osc.start(t);
  osc.stop(end + TAIL);
  parts.sources.push(osc);
  parts.nodes.push(osc, amp);
}

function click(
  ctx: BaseAudioContext,
  out: AudioNode,
  parts: Parts,
  noise: AudioBuffer,
  t: number,
  c: ClickSpec,
  noiseOffset: number,
): void {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = c.filter;
  filter.frequency.value = c.freq;
  if (c.q !== undefined) filter.Q.value = c.q;
  const amp = ctx.createGain();
  const end = envelope(amp.gain, t, c.peak, CLICK_ATTACK, c.decay);
  source.connect(filter).connect(amp).connect(out);
  source.start(t, noiseOffset);
  source.stop(end + TAIL);
  parts.sources.push(source);
  parts.nodes.push(source, filter, amp);
}

/** Disconnect every node of a strike or note once all of its sources have ended. */
function releaseWhenDone(parts: Parts): void {
  let playing = parts.sources.length;
  const ended = () => {
    playing -= 1;
    if (playing > 0) return;
    for (const node of parts.nodes) {
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
    }
  };
  for (const source of parts.sources) source.onended = ended;
}

/** Play one wood strike into `out`, starting at audio time `t`. */
export function playStrike(
  ctx: BaseAudioContext,
  out: AudioNode,
  noise: AudioBuffer,
  t: number,
  s: StrikeSpec,
  noiseOffset = 0,
): void {
  const parts: Parts = { sources: [], nodes: [] };
  if (s.click) click(ctx, out, parts, noise, t, s.click, noiseOffset);
  if (s.body) {
    const { f0, gain, decay } = s.body;
    BODY_MODES.forEach((mode, i) => {
      const f = f0 * mode.ratio;
      sine(ctx, out, parts, t, {
        from: i === 0 ? f * BODY_SHARP : f,
        to: f,
        slide: BODY_SETTLE,
        peak: gain * mode.gain,
        attack: BODY_ATTACK,
        decay: decay * mode.decay,
      });
    });
  }
  if (s.table) {
    const { from, to, peak, decay } = s.table;
    sine(ctx, out, parts, t, { from, to, slide: TABLE_ATTACK + decay, peak, attack: TABLE_ATTACK, decay });
  }
  if (s.glide) {
    const { from, to, time, peak, decay } = s.glide;
    sine(ctx, out, parts, t, { from, to, slide: time, peak, attack: GLIDE_ATTACK, decay });
  }
  releaseWhenDone(parts);
}

/** Play one marimba note into `out`, starting at audio time `t`. */
export function playNote(ctx: BaseAudioContext, out: AudioNode, t: number, n: NoteSpec): void {
  const parts: Parts = { sources: [], nodes: [] };
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = MARIMBA_LOWPASS;
  lowpass.connect(out);
  parts.nodes.push(lowpass);
  for (const partial of MARIMBA_PARTIALS) {
    const f = n.freq * partial.ratio;
    sine(ctx, lowpass, parts, t, {
      from: f,
      to: f,
      slide: 0,
      peak: n.peak * partial.gain,
      attack: NOTE_ATTACK,
      decay: partial.decay ?? n.decay,
    });
  }
  releaseWhenDone(parts);
}
