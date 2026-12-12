// A small stand-in for the Web Audio API. It records every node, connection and automation
// event, and fails the way a browser does on a bad call (for example a ramp to 0).
import { vi } from 'vitest';

export interface ParamEvent {
  type: 'set' | 'linear' | 'exp' | 'target';
  value: number;
  time: number;
  timeConstant?: number;
}

export class FakeParam {
  value: number;
  events: ParamEvent[] = [];
  private readonly context: FakeAudioContext;

  constructor(context: FakeAudioContext, value: number) {
    this.context = context;
    this.value = value;
  }

  setValueAtTime(value: number, time: number): this {
    return this.add({ type: 'set', value, time });
  }

  linearRampToValueAtTime(value: number, time: number): this {
    return this.add({ type: 'linear', value, time });
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    if (!(value > 0)) this.context.fail('RangeError', `exponential ramp to ${value}`);
    return this.add({ type: 'exp', value, time });
  }

  setTargetAtTime(value: number, time: number, timeConstant: number): this {
    if (!(timeConstant >= 0)) this.context.fail('RangeError', `time constant ${timeConstant}`);
    return this.add({ type: 'target', value, time, timeConstant });
  }

  cancelScheduledValues(time: number): this {
    this.events = this.events.filter((e) => e.time < time);
    return this;
  }

  /** The value the param settles at once its automation has run. */
  get final(): number {
    const last = this.events.at(-1);
    return last ? last.value : this.value;
  }

  private add(event: ParamEvent): this {
    if (!Number.isFinite(event.value) || !Number.isFinite(event.time)) {
      this.context.fail('TypeError', `non-finite ${event.type} ${event.value} at ${event.time}`);
    }
    if (event.time < 0) this.context.fail('RangeError', `negative time ${event.time}`);
    this.events.push(event);
    return this;
  }
}

export class FakeNode {
  readonly kind: string;
  readonly context: FakeAudioContext;
  readonly connections: (FakeNode | FakeParam)[] = [];
  disconnected = false;

  constructor(context: FakeAudioContext, kind: string) {
    this.context = context;
    this.kind = kind;
    context.nodes.push(this);
  }

  connect<T extends FakeNode | FakeParam>(target: T): T {
    this.connections.push(target);
    return target;
  }

  /** Keeps `connections` so a test can still read the wiring afterwards. */
  disconnect(): void {
    this.disconnected = true;
  }
}

export class FakeGain extends FakeNode {
  readonly gain: FakeParam;
  constructor(context: FakeAudioContext) {
    super(context, 'gain');
    this.gain = new FakeParam(context, 1);
  }
}

export class FakeBiquad extends FakeNode {
  type = 'lowpass';
  readonly frequency: FakeParam;
  readonly Q: FakeParam;
  readonly gain: FakeParam;
  readonly detune: FakeParam;
  constructor(context: FakeAudioContext) {
    super(context, 'biquad');
    this.frequency = new FakeParam(context, 350);
    this.Q = new FakeParam(context, 1);
    this.gain = new FakeParam(context, 0);
    this.detune = new FakeParam(context, 0);
  }
}

export class FakeCompressor extends FakeNode {
  readonly threshold: FakeParam;
  readonly knee: FakeParam;
  readonly ratio: FakeParam;
  readonly attack: FakeParam;
  readonly release: FakeParam;
  readonly reduction = 0;
  constructor(context: FakeAudioContext) {
    super(context, 'compressor');
    this.threshold = new FakeParam(context, -24);
    this.knee = new FakeParam(context, 30);
    this.ratio = new FakeParam(context, 12);
    this.attack = new FakeParam(context, 0.003);
    this.release = new FakeParam(context, 0.25);
  }
}

/** Oscillators and buffer sources: started and stopped once, then 'ended'. */
export class FakeSource extends FakeNode {
  startTime: number | null = null;
  stopTime: number | null = null;
  offset = 0;
  ended = false;
  onended: (() => void) | null = null;

  start(when = 0, offset = 0): void {
    if (this.startTime !== null) this.context.fail('InvalidStateError', `${this.kind} started twice`);
    this.startTime = when;
    this.offset = offset;
  }

  stop(when = 0): void {
    if (this.startTime === null) this.context.fail('InvalidStateError', `${this.kind} stopped before it started`);
    this.stopTime = when;
  }
}

export class FakeOscillator extends FakeSource {
  type = 'sine';
  readonly frequency: FakeParam;
  readonly detune: FakeParam;
  constructor(context: FakeAudioContext) {
    super(context, 'oscillator');
    this.frequency = new FakeParam(context, 440);
    this.detune = new FakeParam(context, 0);
  }
}

export class FakeBufferSource extends FakeSource {
  buffer: FakeBuffer | null = null;
  loop = false;
  readonly playbackRate: FakeParam;
  constructor(context: FakeAudioContext) {
    super(context, 'buffer-source');
    this.playbackRate = new FakeParam(context, 1);
  }
}

export class FakeBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  get duration(): number {
    return this.length / this.sampleRate;
  }

  getChannelData(channel: number): Float32Array {
    const data = this.channels[channel];
    if (!data) throw new Error(`IndexSizeError: channel ${channel}`);
    return data;
  }
}

export type FakeState = 'suspended' | 'running' | 'closed' | 'interrupted';

export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  /** false makes resume() reject, as a browser does outside a user gesture */
  static resumeWorks = true;

  state: FakeState = 'suspended';
  currentTime = 0;
  readonly sampleRate = 48000;
  readonly nodes: FakeNode[] = [];
  readonly buffers: FakeBuffer[] = [];
  /** every call that a browser would have refused */
  readonly errors: string[] = [];
  resumeCalls = 0;
  readonly destination: FakeNode;

  constructor() {
    this.destination = new FakeNode(this, 'destination');
    FakeAudioContext.instances.push(this);
  }

  createGain(): FakeGain {
    return new FakeGain(this);
  }

  createOscillator(): FakeOscillator {
    return new FakeOscillator(this);
  }

  createBufferSource(): FakeBufferSource {
    return new FakeBufferSource(this);
  }

  createBiquadFilter(): FakeBiquad {
    return new FakeBiquad(this);
  }

  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor(this);
  }

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): FakeBuffer {
    if (!(numberOfChannels >= 1 && length >= 1 && sampleRate >= 3000 && sampleRate <= 768000)) {
      this.fail('NotSupportedError', `buffer ${numberOfChannels} x ${length} at ${sampleRate}`);
    }
    const buffer = new FakeBuffer(numberOfChannels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  /** Like a browser, the state changes a moment after the call, then the promise settles. */
  resume(): Promise<void> {
    this.resumeCalls += 1;
    return Promise.resolve().then(() => {
      if (this.state === 'closed') throw new Error('InvalidStateError: closed');
      if (!FakeAudioContext.resumeWorks) throw new Error('NotAllowedError: no user gesture');
      this.state = 'running';
    });
  }

  suspend(): Promise<void> {
    if (this.state !== 'closed') this.state = 'suspended';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }

  /** Move the clock on and fire 'ended' on every source whose stop time has passed. */
  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const node of this.nodes) {
      if (!(node instanceof FakeSource) || node.ended || node.stopTime === null) continue;
      if (node.stopTime <= this.currentTime) {
        node.ended = true;
        node.onended?.();
      }
    }
  }

  fail(name: string, message: string): never {
    this.errors.push(`${name}: ${message}`);
    const error = new Error(message);
    error.name = name;
    throw error;
  }
}

/** Put the fake in place of window.AudioContext, with no contexts made yet. */
export function installFakeAudio(): void {
  FakeAudioContext.instances = [];
  FakeAudioContext.resumeWorks = true;
  vi.stubGlobal('AudioContext', FakeAudioContext);
}

/** The context the code under test made most recently. */
export function lastContext(): FakeAudioContext {
  const context = FakeAudioContext.instances.at(-1);
  if (!context) throw new Error('no AudioContext was created');
  return context;
}

export interface Envelope {
  start: number;
  peak: number;
  attack: number;
  decay: number;
  end: number;
  floor: [number, number];
}

/** Read a gain envelope written as set, exponential ramp up, exponential ramp down. Null for any other shape. */
export function readEnvelope(param: FakeParam): Envelope | null {
  const [set, rise, fall] = param.events;
  if (param.events.length !== 3 || set?.type !== 'set' || rise?.type !== 'exp' || fall?.type !== 'exp') return null;
  return {
    start: set.time,
    peak: rise.value,
    attack: rise.time - set.time,
    decay: fall.time - rise.time,
    end: fall.time,
    floor: [set.value, fall.value],
  };
}
