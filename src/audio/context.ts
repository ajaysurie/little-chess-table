// The audio graph of DESIGN.md 5.1, started by the first touch (9.7, trap 1):
//
//   sound nodes -> sfx gain (volume) -> master gain 0.9 -> compressor -> destination
import { mulberry32 } from '../chess/rng';

export type AudioStatus = 'none' | 'suspended' | 'running' | 'closed';

export interface AudioGraph {
  ctx: AudioContext;
  /** Every sound connects here. Volume, mute, ducking and the microphone rule set its gain. */
  sfx: GainNode;
  master: GainNode;
  compressor: DynamicsCompressorNode;
  /** One second of mono white noise, reused by every click. */
  noise: AudioBuffer;
}

export const DEFAULT_VOLUME = 0.8;
export const MASTER_GAIN = 0.9;
export const COMPRESSOR = { threshold: -14, knee: 12, ratio: 3, attack: 0.003, release: 0.12 } as const;

/** Time constant (s) of every sfx level change, so volume, ducking and mute never click. */
const LEVEL_GLIDE = 0.03;
/** After a touch asks the context to start, sounds may be scheduled for this long (ms) before it reports running. */
const START_GRACE_MS = 1000;
const NOISE_SEED = 0x5ea;

interface AudioGlobals {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  navigator?: { userActivation?: { isActive: boolean; hasBeenActive: boolean } };
}
const globals = globalThis as unknown as AudioGlobals;

let graph: AudioGraph | null = null;
let unavailable = false;
let touched = false;
let sfxLevel = DEFAULT_VOLUME;
let startAskedAt: number | null = null;
let startRequest = 0;
const startListeners: (() => void)[] = [];

const now = (): number => performance.now();

/**
 * The app calls this from its pointerdown, pointerup and touchend handlers. The first call that a
 * browser accepts as a user gesture creates the AudioContext and resumes it. Later calls resume it
 * again if the system suspended it (iOS does this in the background). Never throws.
 */
export function unlockAudio(): void {
  touched = true;
  if (unavailable) return;
  try {
    if (!mayStart()) return;
    if (!graph || graph.ctx.state === 'closed') graph = buildGraph();
    if (!graph) return;
    if (graph.ctx.state !== 'running') wake(graph.ctx);
    for (const listener of startListeners) listener();
  } catch {
    // No sound is better than a broken touch.
  }
}

/** 'none' until the first touch has created the context. iOS's 'interrupted' counts as suspended. */
export function audioState(): AudioStatus {
  if (!graph) return 'none';
  const state = graph.ctx.state;
  if (state === 'running' || state === 'closed') return state;
  return 'suspended';
}

/** True once unlockAudio() has been called: the first touch has happened. */
export function audioTouched(): boolean {
  return touched;
}

/** The graph when a sound can start now: running, or just asked to start by a touch. */
export function playableGraph(): AudioGraph | null {
  if (!graph) return null;
  const state = graph.ctx.state;
  if (state === 'running') return graph;
  const starting = startAskedAt !== null && now() - startAskedAt < START_GRACE_MS;
  return state !== 'closed' && starting ? graph : null;
}

/** Set the sfx gain. Before the graph exists the level is kept and used when it is built. */
export function setSfxLevel(level: number): void {
  if (level === sfxLevel) return;
  sfxLevel = level;
  if (!graph) return;
  try {
    graph.sfx.gain.setTargetAtTime(level, graph.ctx.currentTime, LEVEL_GLIDE);
  } catch {
    // A level that cannot be set leaves the old one.
  }
}

/** Called after each touch that creates or wakes the context, so sounds held for it can play. */
export function onAudioStart(listener: () => void): void {
  startListeners.push(listener);
}

/**
 * Chrome refuses, and warns in the console, when a context starts before any user activation. A
 * touch's pointerdown is not one, and neither is a script-made event. When the browser can tell,
 * wait for a touch that counts; the touchend or pointerup of the same tap does.
 */
function mayStart(): boolean {
  const activation = globals.navigator?.userActivation;
  return !activation || activation.isActive || activation.hasBeenActive;
}

function buildGraph(): AudioGraph | null {
  const Context = globals.AudioContext ?? globals.webkitAudioContext;
  if (!Context) {
    unavailable = true;
    return null;
  }
  let ctx: AudioContext | null = null;
  try {
    ctx = new Context();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = COMPRESSOR.threshold;
    compressor.knee.value = COMPRESSOR.knee;
    compressor.ratio.value = COMPRESSOR.ratio;
    compressor.attack.value = COMPRESSOR.attack;
    compressor.release.value = COMPRESSOR.release;
    const master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    const sfx = ctx.createGain();
    sfx.gain.value = sfxLevel;
    sfx.connect(master);
    master.connect(compressor);
    compressor.connect(ctx.destination);
    return { ctx, sfx, master, compressor, noise: whiteNoise(ctx) };
  } catch {
    unavailable = true;
    if (ctx) Promise.resolve(ctx.close()).catch(() => undefined);
    return null;
  }
}

function whiteNoise(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const random = mulberry32(NOISE_SEED);
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
  return buffer;
}

/** Resume inside the gesture, and start a silent sound in it, which older iOS needs to unlock audio. */
function wake(ctx: AudioContext): void {
  const request = ++startRequest;
  const settled = () => {
    if (request === startRequest) startAskedAt = null;
  };
  const resumed = ctx.resume();
  startAskedAt = now();
  Promise.resolve(resumed).then(settled, settled);

  const silence = ctx.createBufferSource();
  silence.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  silence.connect(ctx.destination);
  silence.onended = () => silence.disconnect();
  silence.start(0);
}
