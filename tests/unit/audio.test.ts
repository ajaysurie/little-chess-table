import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOUND_NAMES } from '../../src/audio/recipes';
import type { SoundName } from '../../src/audio/types';
import type { PieceSymbol } from '../../src/chess/types';
import {
  FakeAudioContext,
  FakeBiquad,
  FakeBufferSource,
  FakeCompressor,
  FakeGain,
  FakeNode,
  FakeOscillator,
  FakeSource,
  installFakeAudio,
  lastContext,
  readEnvelope,
  type Envelope,
  type FakeParam,
} from './helpers/fakeAudio';

type Sound = typeof import('../../src/audio/sound');

/** DESIGN.md 5.3, in its order. */
const ALL_SOUNDS: SoundName[] = [
  'pickup',
  'clack',
  'thud',
  'tok',
  'tray',
  'rock',
  'knock',
  'nod',
  'chime',
  'listen-on',
  'listen-off',
  'win',
  'end',
  'tip',
  'press',
  'reset',
];
const PIECES: PieceSymbol[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const PITCH: Record<PieceSymbol, number> = { p: 392, n: 349, b: 349, r: 311, q: 294, k: 262 };

// performance.now() drives the strike limiter and the start grace period; tests move it by hand.
let clock = 1000;
const tick = (ms: number): void => {
  clock += ms;
};

beforeEach(() => {
  clock = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  installFakeAudio();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A fresh copy of the audio modules, as on a page load. */
async function load(): Promise<Sound> {
  vi.resetModules();
  return import('../../src/audio/sound');
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The first touch, then let resume() settle. */
async function touched(sound: Sound): Promise<FakeAudioContext> {
  sound.unlockAudio();
  await settle();
  return lastContext();
}

function nodesMadeBy(ctx: FakeAudioContext, run: () => void): FakeNode[] {
  const before = ctx.nodes.length;
  run();
  return ctx.nodes.slice(before);
}

function only<T>(items: T[]): T {
  expect(items).toHaveLength(1);
  return items[0];
}

function graphOf(ctx: FakeAudioContext): { compressor: FakeCompressor; master: FakeGain; sfx: FakeGain } {
  const compressor = only(ctx.nodes.filter((n): n is FakeCompressor => n instanceof FakeCompressor));
  const master = only(ctx.nodes.filter((n): n is FakeGain => n instanceof FakeGain && n.connections.includes(compressor)));
  const sfx = only(ctx.nodes.filter((n): n is FakeGain => n instanceof FakeGain && n.connections.includes(master)));
  return { compressor, master, sfx };
}

function envelopeOf(gain: FakeGain): Envelope {
  const envelope = readEnvelope(gain.gain);
  if (!envelope) throw new Error(`not an envelope: ${JSON.stringify(gain.gain.events)}`);
  return envelope;
}

/** The first gain downstream of a node: its envelope. */
function ampOf(node: FakeNode): FakeGain {
  let current: FakeNode | FakeParam | undefined = node;
  while (current instanceof FakeNode && !(current instanceof FakeGain)) current = current.connections[0];
  if (!(current instanceof FakeGain)) throw new Error(`${node.kind} feeds no gain`);
  return current;
}

interface Tone extends Envelope {
  from: number;
  to: number;
  /** seconds taken to glide from `from` to `to` */
  slide: number;
  into: FakeNode;
}

/** Every sine a sound made, in start order. */
function tones(nodes: FakeNode[]): Tone[] {
  return nodes
    .filter((n): n is FakeOscillator => n instanceof FakeOscillator)
    .map((osc) => {
      expect(osc.type).toBe('sine');
      const amp = ampOf(osc);
      expect(osc.connections).toEqual([amp]);
      const envelope = envelopeOf(amp);
      expect(osc.startTime).toBe(envelope.start);
      const [set, ramp] = osc.frequency.events;
      expect(set).toMatchObject({ type: 'set', time: envelope.start });
      if (ramp) expect(ramp.type).toBe('exp');
      return {
        ...envelope,
        from: set.value,
        to: ramp ? ramp.value : set.value,
        slide: ramp ? ramp.time - set.time : 0,
        into: amp.connections[0] as FakeNode,
      };
    })
    .sort((a, b) => a.start - b.start);
}

/** The lowest body mode of each strike: it starts 6% sharp. */
function fundamentals(all: Tone[]): Tone[] {
  return all.filter((t) => Math.abs(t.from / t.to - 1.06) < 1e-9);
}

interface Click extends Envelope {
  filter: string;
  freq: number;
  q: number;
  offset: number;
}

/** Every noise click a sound made, in start order. */
function clicks(nodes: FakeNode[]): Click[] {
  return nodes
    .filter((n): n is FakeBufferSource => n instanceof FakeBufferSource && (n.buffer?.length ?? 0) > 1)
    .map((source) => {
      const filter = source.connections[0];
      if (!(filter instanceof FakeBiquad)) throw new Error('a click goes through a filter');
      const envelope = envelopeOf(ampOf(filter));
      expect(source.startTime).toBe(envelope.start);
      return { ...envelope, filter: filter.type, freq: filter.frequency.value, q: filter.Q.value, offset: source.offset };
    })
    .sort((a, b) => a.start - b.start);
}

/** `actual` is within `share` (0.03 = 3%) of `expected`. */
function near(actual: number, expected: number, share: number): void {
  expect(Math.abs(actual / expected - 1)).toBeLessThanOrEqual(share + 1e-9);
}

describe('starting sound on the first touch (DESIGN.md 5.1, 5.4, 9.7 trap 1)', () => {
  it('makes no AudioContext before the first touch, and plays and logs nothing', async () => {
    const sound = await load();
    const log: string[] = [];
    sound.setAudioLog(log);
    sound.playSound('clack');
    sound.playSound('win');
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(sound.audioState()).toBe('none');

    sound.unlockAudio();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(log).toEqual([]);
    const ctx = lastContext();
    expect(nodesMadeBy(ctx, () => sound.playSound('clack')).length).toBeGreaterThan(0);
    expect(log).toEqual(['clack']);

    sound.unlockAudio();
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it('resumes inside the touch and starts a silent sound for iOS, then reports running', async () => {
    const sound = await load();
    sound.unlockAudio();
    const ctx = lastContext();
    expect(ctx.resumeCalls).toBe(1);
    const silence = only(
      ctx.nodes.filter((n): n is FakeBufferSource => n instanceof FakeBufferSource && n.buffer?.length === 1),
    );
    expect(silence.connections).toEqual([ctx.destination]);
    expect(silence.startTime).toBe(0);
    expect(sound.audioState()).toBe('suspended');

    await settle();
    expect(sound.audioState()).toBe('running');
    sound.unlockAudio();
    expect(ctx.resumeCalls).toBe(1);
  });

  it('keeps a context suspended in the background quiet until the next touch resumes it', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    ctx.state = 'suspended';
    expect(sound.audioState()).toBe('suspended');
    expect(nodesMadeBy(ctx, () => sound.playSound('clack'))).toEqual([]);

    sound.unlockAudio();
    expect(ctx.resumeCalls).toBe(2);
    tick(200);
    expect(clicks(nodesMadeBy(ctx, () => sound.playSound('clack')))).toHaveLength(1);
    await settle();
    expect(sound.audioState()).toBe('running');

    ctx.state = 'closed';
    expect(sound.audioState()).toBe('closed');
  });

  it('without a user activation yet, waits for the tap that counts and then plays what the touch asked for', async () => {
    const activation = { isActive: false, hasBeenActive: false };
    vi.stubGlobal('navigator', { userActivation: activation });
    const sound = await load();
    const log: string[] = [];
    sound.setAudioLog(log);

    sound.unlockAudio(); // the pointerdown of a touch: Chrome does not count it
    sound.playSound('pickup');
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(log).toEqual(['pickup']);

    activation.isActive = true;
    activation.hasBeenActive = true;
    tick(120);
    sound.unlockAudio(); // the touchend of the same tap
    const pickup = only(clicks(lastContext().nodes));
    expect(pickup.filter).toBe('bandpass');
    near(pickup.freq, 2400, 0.03);
  });

  it('forgets what the first touch asked for once it is half a second old', async () => {
    const activation = { isActive: false, hasBeenActive: false };
    vi.stubGlobal('navigator', { userActivation: activation });
    const sound = await load();
    sound.unlockAudio();
    sound.playSound('pickup');
    tick(600);
    activation.isActive = true;
    sound.unlockAudio();
    expect(clicks(lastContext().nodes)).toEqual([]);
  });

  it('stays silent and never throws without Web Audio', async () => {
    vi.stubGlobal('AudioContext', undefined);
    let sound = await load();
    expect(() => {
      sound.unlockAudio();
      for (const name of ALL_SOUNDS) sound.playSound(name);
      sound.setDucked(true);
      sound.setVolume(0.5);
    }).not.toThrow();
    expect(sound.audioState()).toBe('none');

    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('no audio device');
        }
      },
    );
    sound = await load();
    expect(() => {
      sound.unlockAudio();
      sound.unlockAudio();
      sound.playSound('clack');
    }).not.toThrow();
    expect(sound.audioState()).toBe('none');
  });
});

describe('the audio graph (DESIGN.md 5.1)', () => {
  it('wires sfx 0.8 -> master 0.9 -> compressor -> destination with the spec compressor', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    const { compressor, master, sfx } = graphOf(ctx);
    expect(compressor.connections).toEqual([ctx.destination]);
    expect({
      threshold: compressor.threshold.value,
      knee: compressor.knee.value,
      ratio: compressor.ratio.value,
      attack: compressor.attack.value,
      release: compressor.release.value,
    }).toEqual({ threshold: -14, knee: 12, ratio: 3, attack: 0.003, release: 0.12 });
    expect(master.connections).toEqual([compressor]);
    expect(master.gain.value).toBe(0.9);
    expect(sfx.connections).toEqual([master]);
    expect(sfx.gain.value).toBe(0.8);
  });

  it('starts the first sounds of a new context 0.1 s in, once its compressor has settled', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    expect(only(clicks(nodesMadeBy(ctx, () => sound.playSound('clack')))).start).toBeCloseTo(0.1, 9);
    ctx.currentTime = 5;
    tick(1000);
    expect(only(clicks(nodesMadeBy(ctx, () => sound.playSound('clack')))).start).toBeCloseTo(5.01, 9);
  });

  it('connects every sound to the speakers only through the sfx gain', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    const { sfx } = graphOf(ctx);
    for (const name of ALL_SOUNDS) {
      tick(1000);
      const nodes = nodesMadeBy(ctx, () => sound.playSound(name, { piece: 'n' }));
      const own = new Set<FakeNode | FakeParam>([...nodes, sfx]);
      for (const node of nodes) for (const target of node.connections) expect(own.has(target), name).toBe(true);
      expect(nodes.some((n) => n.connections.includes(sfx)), name).toBe(true);
    }
  });

  it('makes one second of mono white noise once and reuses it for every click', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    for (const name of ALL_SOUNDS) {
      tick(1000);
      sound.playSound(name);
    }
    const buffer = only(ctx.buffers.filter((b) => b.length > 1));
    expect(buffer.numberOfChannels).toBe(1);
    expect(buffer.duration).toBe(1);
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let power = 0;
    for (const x of buffer.getChannelData(0)) {
      min = Math.min(min, x);
      max = Math.max(max, x);
      sum += x;
      power += x * x;
    }
    expect(min).toBeGreaterThanOrEqual(-1);
    expect(max).toBeLessThanOrEqual(1);
    expect(Math.abs(sum / buffer.length)).toBeLessThan(0.02);
    expect(power / buffer.length).toBeCloseTo(1 / 3, 1);
    const used = ctx.nodes.filter((n): n is FakeBufferSource => n instanceof FakeBufferSource && n.buffer !== null);
    expect(new Set(used.filter((n) => n.buffer !== null && n.buffer.length > 1).map((n) => n.buffer))).toEqual(
      new Set([buffer]),
    );
  });
});

describe('envelopes and node lifetimes (DESIGN.md 5.1)', () => {
  it('starts every envelope at 0.0001, ramps it exponentially to its peak and back to 0.0001', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    for (const name of ALL_SOUNDS) {
      tick(1000);
      const gains = nodesMadeBy(ctx, () => sound.playSound(name)).filter((n): n is FakeGain => n instanceof FakeGain);
      expect(gains.length, name).toBeGreaterThan(0);
      for (const gain of gains) {
        expect(gain.gain.events.map((e) => e.type), name).toEqual(['set', 'exp', 'exp']);
        const envelope = envelopeOf(gain);
        expect(envelope.floor).toEqual([0.0001, 0.0001]);
        expect(envelope.peak).toBeGreaterThan(0.0001);
        expect(envelope.attack).toBeGreaterThan(0);
        expect(envelope.decay).toBeGreaterThan(0);
      }
    }
    expect(ctx.errors).toEqual([]);
  });

  it('stops every source just after its tail and lets its nodes go once it ends', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    for (const name of ALL_SOUNDS) {
      tick(1000);
      const nodes = nodesMadeBy(ctx, () => sound.playSound(name));
      const sources = nodes.filter((n): n is FakeSource => n instanceof FakeSource);
      expect(sources.length, name).toBeGreaterThan(0);
      for (const source of sources) {
        const end = envelopeOf(ampOf(source)).end;
        expect(source.stopTime, name).not.toBeNull();
        expect(source.stopTime ?? 0).toBeGreaterThanOrEqual(end);
        expect((source.stopTime ?? 0) - end).toBeLessThanOrEqual(0.05);
      }
      expect(nodes.some((n) => n.disconnected), name).toBe(false);
      ctx.advance(3);
      expect(nodes.every((n) => n.disconnected), name).toBe(true);
    }
  });

  it('plays every sound for every piece with no call a browser would refuse', async () => {
    expect([...SOUND_NAMES].sort()).toEqual([...ALL_SOUNDS].sort());
    const sound = await load();
    const ctx = await touched(sound);
    for (const name of ALL_SOUNDS) {
      for (const piece of [undefined, ...PIECES]) {
        tick(1000);
        let made: FakeNode[] = [];
        expect(() => {
          made = nodesMadeBy(ctx, () => sound.playSound(name, piece ? { piece } : undefined));
        }).not.toThrow();
        expect(made.length, `${name} ${piece}`).toBeGreaterThan(0);
      }
    }
    expect(ctx.errors).toEqual([]);
  });
});

describe('strikes (DESIGN.md 5.2, 5.3)', () => {
  it('strikes a clack at the piece pitch (pawn 392 Hz, king 262 Hz), shifted at most 3% in pitch and 8% in gain', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    sound.setSoundSeed(11);
    for (const piece of PIECES) {
      const heard = new Set<number>();
      for (let i = 0; i < 25; i++) {
        tick(150);
        const body = only(fundamentals(tones(nodesMadeBy(ctx, () => sound.playSound('clack', { piece })))));
        near(body.to, PITCH[piece], 0.03);
        near(body.peak, 0.3, 0.08);
        heard.add(body.to);
      }
      expect(heard.size).toBeGreaterThan(20);
    }
    tick(150);
    near(only(fundamentals(tones(nodesMadeBy(ctx, () => sound.playSound('clack')))) ).to, 392, 0.03);
  });

  it('builds a clack from a 3200 Hz click, three bar modes and a 110 Hz table thump', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    const nodes = nodesMadeBy(ctx, () => sound.playSound('clack', { piece: 'p' }));
    const click = only(clicks(nodes));
    expect(click.filter).toBe('bandpass');
    near(click.freq, 3200, 0.03);
    expect(click.q).toBeCloseTo(1.1, 9);
    near(click.peak, 0.2, 0.08);
    expect(click.attack).toBeCloseTo(0.001, 9);
    expect(click.decay).toBeCloseTo(0.014, 9);

    const all = tones(nodes);
    expect(all).toHaveLength(4);
    const body = only(fundamentals(all));
    expect(body.slide).toBeCloseTo(0.03, 9);
    expect(body.decay).toBeCloseTo(0.085, 9);
    const mode2 = only(all.filter((t) => Math.abs(t.to / body.to - 2.76) < 1e-9));
    const mode3 = only(all.filter((t) => Math.abs(t.to / body.to - 5.4) < 1e-9));
    for (const [mode, gain, decay] of [
      [mode2, 0.42, 0.6],
      [mode3, 0.16, 0.35],
    ] as const) {
      expect(mode.from).toBe(mode.to);
      expect(mode.peak / body.peak).toBeCloseTo(gain, 9);
      expect(mode.decay).toBeCloseTo(0.085 * decay, 9);
      expect(mode.start).toBe(body.start);
    }
    const table = only(all.filter((t) => t.to === 110));
    expect(table.from).toBe(110);
    near(table.peak, 0.1, 0.08);
    expect(table.attack).toBeCloseTo(0.002, 9);
    expect(table.decay).toBeCloseTo(0.07, 9);
    // One random gain shift moves the whole strike together.
    expect(click.peak / 0.2).toBeCloseTo(body.peak / 0.3, 9);
    expect(table.peak / 0.1).toBeCloseTo(body.peak / 0.3, 9);
  });

  it('lands a thud low and heavy, then a clack at 60% 110 ms later', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    const nodes = nodesMadeBy(ctx, () => sound.playSound('thud', { piece: 'r' }));
    const found = clicks(nodes);
    expect(found).toHaveLength(2);
    const [landing, follow] = found;
    expect(follow.start - landing.start).toBeCloseTo(0.11, 9);
    expect(landing.filter).toBe('lowpass');
    near(landing.freq, 900, 0.03);
    near(landing.peak, 0.16, 0.08);
    expect(landing.decay).toBeCloseTo(0.03, 9);
    expect(follow.filter).toBe('bandpass');
    near(follow.freq, 3200, 0.03);
    near(follow.peak, 0.2 * 0.6, 0.08);

    const bodies = fundamentals(tones(nodes));
    expect(bodies).toHaveLength(2);
    const [low, high] = bodies;
    expect(low.start).toBe(landing.start);
    near(low.to, 0.6 * 311, 0.03);
    near(low.peak, 0.34, 0.08);
    expect(low.decay).toBeCloseTo(0.13, 9);
    expect(high.start).toBe(follow.start);
    near(high.to, 311, 0.03);
    near(high.peak, 0.3 * 0.6, 0.08);
    expect(high.decay).toBeCloseTo(0.085, 9);

    const table = only(tones(nodes).filter((t) => t.from === 95));
    expect(table.to).toBe(70);
    expect(table.slide).toBeCloseTo(0.152, 9);
    near(table.peak, 0.22, 0.08);
    expect(table.decay).toBeCloseTo(0.15, 9);
  });

  it('makes pickup and tray soft clicks, with a sine lifting from 520 to 640 Hz on pickup', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    const pickup = nodesMadeBy(ctx, () => sound.playSound('pickup'));
    const click = only(clicks(pickup));
    expect(click.filter).toBe('bandpass');
    near(click.freq, 2400, 0.03);
    expect(click.q).toBeCloseTo(0.8, 9);
    near(click.peak, 0.05, 0.08);
    expect(click.decay).toBeCloseTo(0.035, 9);
    const lift = only(tones(pickup));
    near(lift.from, 520, 0.03);
    expect(lift.to / lift.from).toBeCloseTo(640 / 520, 9);
    expect(lift.slide).toBeCloseTo(0.04, 9);
    near(lift.peak, 0.025, 0.08);
    expect(lift.decay).toBeCloseTo(0.05, 9);

    tick(1000);
    const tray = nodesMadeBy(ctx, () => sound.playSound('tray'));
    expect(tones(tray)).toEqual([]);
    const trayClick = only(clicks(tray));
    expect(trayClick.filter).toBe('bandpass');
    near(trayClick.freq, 1800, 0.03);
    expect(trayClick.q).toBe(1);
    near(trayClick.peak, 0.05, 0.08);
    expect(trayClick.decay).toBeCloseTo(0.02, 9);
  });

  const STRIKE_PLANS: { name: SoundName; piece?: PieceSymbol; at: number[]; f0: number[]; peak: number[]; decay: number }[] =
    [
      { name: 'clack', piece: 'n', at: [0], f0: [349], peak: [0.3], decay: 0.085 },
      { name: 'tok', piece: 'q', at: [0], f0: [294 * 0.9], peak: [0.3 * 0.45], decay: 0.085 },
      {
        name: 'rock',
        piece: 'b',
        at: [0, 0.12, 0.23, 0.33],
        f0: [349, 349, 349, 349],
        peak: [0.16, 0.11, 0.07, 0.04],
        decay: 0.04,
      },
      { name: 'knock', at: [0, 0.15], f0: [330, 392], peak: [0.15, 0.15], decay: 0.085 },
      { name: 'tip', at: [0, 0.26, 0.42], f0: [196, 196, 196], peak: [0.2, 0.12, 0.06], decay: 0.085 },
      { name: 'press', at: [0], f0: [440], peak: [0.09], decay: 0.04 },
      {
        name: 'reset',
        at: Array.from({ length: 8 }, (_, i) => (0.52 * i) / 7),
        f0: Array<number>(8).fill(392),
        peak: Array<number>(8).fill(0.3 * 0.35),
        decay: 0.085,
      },
    ];

  it.each(STRIKE_PLANS)('strikes $name at its times, pitches and gains', async (plan) => {
    const sound = await load();
    const ctx = await touched(sound);
    const nodes = nodesMadeBy(ctx, () => sound.playSound(plan.name, plan.piece ? { piece: plan.piece } : undefined));
    const bodies = fundamentals(tones(nodes));
    expect(bodies).toHaveLength(plan.at.length);
    expect(clicks(nodes)).toHaveLength(plan.at.length);
    bodies.forEach((body, i) => {
      expect(body.start - bodies[0].start).toBeCloseTo(plan.at[i], 9);
      near(body.to, plan.f0[i], 0.03);
      near(body.peak, plan.peak[i], 0.08);
      expect(body.decay).toBeCloseTo(plan.decay, 9);
    });
  });

  it('gives the same strikes for the same seed, and different ones for another', async () => {
    async function listen(seed: number): Promise<number[]> {
      const sound = await load();
      const ctx = await touched(sound);
      sound.setSoundSeed(seed);
      const heard: number[] = [];
      for (let i = 0; i < 6; i++) {
        tick(200);
        const nodes = nodesMadeBy(ctx, () => sound.playSound('clack', { piece: 'r' }));
        const click = only(clicks(nodes));
        heard.push(only(fundamentals(tones(nodes))).to, click.peak, click.offset);
      }
      return heard;
    }
    const first = await listen(42);
    expect(await listen(42)).toEqual(first);
    expect(await listen(43)).not.toEqual(first);
  });
});

describe('the strike limit (DESIGN.md 5.4)', () => {
  it('drops a fifth strike that would start within 100 ms of four others', async () => {
    const sound = await load();
    const log: string[] = [];
    sound.setAudioLog(log);
    const ctx = await touched(sound);
    const strikes = (): number => clicks(ctx.nodes).length;

    for (let i = 0; i < 5; i++) sound.playSound('clack');
    expect(strikes()).toBe(4);
    expect(log).toEqual(['clack', 'clack', 'clack', 'clack']);

    // Marimba notes are not strikes.
    const notes = nodesMadeBy(ctx, () => sound.playSound('chime'));
    expect(notes.filter((n) => n instanceof FakeBiquad)).toHaveLength(4);

    tick(99);
    sound.playSound('clack');
    expect(strikes()).toBe(4);
    tick(1);
    sound.playSound('clack');
    expect(strikes()).toBe(5);
  });

  it('counts each strike of a sound at its own start time', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    sound.playSound('rock');
    expect(clicks(ctx.nodes)).toHaveLength(4);
    // The rock's first strike starts now, so only three more fit in its first 100 ms.
    for (let i = 0; i < 4; i++) sound.playSound('clack');
    expect(clicks(ctx.nodes)).toHaveLength(7);
    // Eight strikes over 520 ms never put more than two in any 100 ms.
    tick(1000);
    sound.playSound('reset');
    expect(clicks(ctx.nodes)).toHaveLength(15);
  });
});

describe('marimba notes (DESIGN.md 5.2, 5.3)', () => {
  /** [start, frequency, peak, decay of the fundamental] */
  const NOTE_PLANS: { name: SoundName; notes: [number, number, number, number?][] }[] = [
    { name: 'nod', notes: [[0, 392, 0.08]] },
    {
      name: 'chime',
      notes: [
        [0, 587.33, 0.16],
        [0.11, 739.99, 0.16],
        [0.22, 880, 0.16],
        [0.33, 1174.66, 0.09],
      ],
    },
    {
      name: 'listen-on',
      notes: [
        [0, 659.25, 0.09],
        [0.09, 880, 0.09],
      ],
    },
    {
      name: 'listen-off',
      notes: [
        [0, 880, 0.07],
        [0.09, 659.25, 0.07],
      ],
    },
    {
      name: 'win',
      notes: [
        [0, 587.33, 0.15],
        [0.14, 739.99, 0.15],
        [0.28, 880, 0.15],
        [0.42, 1174.66, 0.11],
        [0.7, 1479.98, 0.09, 1.6],
      ],
    },
    {
      name: 'end',
      notes: [
        [0, 440, 0.12],
        [0.22, 369.99, 0.12],
        [0.44, 293.66, 0.12],
      ],
    },
  ];

  it.each(NOTE_PLANS)('plays $name as tuned notes with 1 : 4 : 10 partials through a 6 kHz lowpass', async (plan) => {
    const sound = await load();
    const ctx = await touched(sound);
    const { sfx } = graphOf(ctx);
    const nodes = nodesMadeBy(ctx, () => sound.playSound(plan.name, { piece: 'k' }));
    expect(clicks(nodes)).toEqual([]);
    const lowpasses = nodes.filter((n): n is FakeBiquad => n instanceof FakeBiquad);
    expect(lowpasses).toHaveLength(plan.notes.length);
    const all = tones(nodes);
    const first = all[0].start;
    plan.notes.forEach(([at, freq, peak, decay = 0.9], i) => {
      const lowpass = lowpasses[i];
      expect(lowpass.type).toBe('lowpass');
      expect(lowpass.frequency.value).toBe(6000);
      expect(lowpass.connections).toEqual([sfx]);
      const partials = all.filter((t) => t.into === lowpass).sort((a, b) => a.to - b.to);
      expect(partials).toHaveLength(3);
      const [fundamental, fourth, tenth] = partials;
      expect(fundamental.to).toBe(freq);
      expect(fundamental.from).toBe(freq);
      expect(fourth.to / freq).toBeCloseTo(4, 9);
      expect(tenth.to / freq).toBeCloseTo(10, 9);
      for (const partial of partials) {
        expect(partial.start - first).toBeCloseTo(at, 9);
        expect(partial.attack).toBeCloseTo(0.004, 9);
      }
      expect(fundamental.peak).toBeCloseTo(peak, 9);
      expect(fundamental.decay).toBeCloseTo(decay, 9);
      expect(fourth.peak).toBeCloseTo(peak / 4, 9);
      expect(fourth.decay).toBeCloseTo(0.22, 9);
      expect(tenth.peak).toBeCloseTo(peak * 0.06, 9);
      expect(tenth.decay).toBeCloseTo(0.06, 9);
    });
  });
});

describe('volume, ducking, mute and the microphone (DESIGN.md 5.4)', () => {
  it('drops the sfx gain smoothly to 35% while the coach speaks', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    const { sfx, master } = graphOf(ctx);
    sound.setDucked(true);
    expect(sfx.gain.final).toBeCloseTo(0.8 * 0.35, 9);
    expect(sfx.gain.events.at(-1)?.type).toBe('target');
    expect(master.gain.final).toBe(0.9);
    expect(nodesMadeBy(ctx, () => sound.playSound('clack')).length).toBeGreaterThan(0);

    sound.setDucked(false);
    expect(sfx.gain.final).toBeCloseTo(0.8, 9);
    sound.setVolume(0.5);
    sound.setDucked(true);
    expect(sfx.gain.final).toBeCloseTo(0.5 * 0.35, 9);
  });

  it('builds the graph at the level set before the first touch', async () => {
    const sound = await load();
    sound.setVolume(0.6);
    sound.setDucked(true);
    const ctx = await touched(sound);
    expect(graphOf(ctx).sfx.gain.value).toBeCloseTo(0.6 * 0.35, 9);
  });

  it('plays nothing while the microphone is open, and fades what still rings', async () => {
    const sound = await load();
    const log: string[] = [];
    sound.setAudioLog(log);
    const ctx = await touched(sound);
    const { sfx } = graphOf(ctx);
    sound.playSound('listen-on');
    sound.setMicOpen(true);
    expect(sfx.gain.final).toBe(0);
    for (const name of ALL_SOUNDS) {
      tick(1000);
      expect(nodesMadeBy(ctx, () => sound.playSound(name)), name).toEqual([]);
    }
    expect(log).toEqual(['listen-on']);

    sound.setMicOpen(false);
    expect(sfx.gain.final).toBeCloseTo(0.8, 9);
    expect(nodesMadeBy(ctx, () => sound.playSound('listen-off')).length).toBeGreaterThan(0);
    expect(log).toEqual(['listen-on', 'listen-off']);
  });

  it('sets the sfx gain from volume and mute, and builds nothing while muted or at zero', async () => {
    const sound = await load();
    const ctx = await touched(sound);
    const { sfx } = graphOf(ctx);
    sound.setVolume(0.3);
    expect(sfx.gain.final).toBeCloseTo(0.3, 9);
    sound.setMuted(true);
    expect(sfx.gain.final).toBe(0);
    expect(nodesMadeBy(ctx, () => sound.playSound('clack'))).toEqual([]);
    sound.setMuted(false);
    expect(sfx.gain.final).toBeCloseTo(0.3, 9);
    sound.setVolume(2);
    expect(sfx.gain.final).toBe(1);
    sound.setVolume(-1);
    expect(sfx.gain.final).toBe(0);
    tick(1000);
    expect(nodesMadeBy(ctx, () => sound.playSound('clack'))).toEqual([]);
    sound.setVolume(Number.NaN);
    expect(sfx.gain.final).toBe(0);
  });
});

describe('the test-mode audio log (DESIGN.md 9.5, E23)', () => {
  it('records every played sound name in order, nothing before the first touch, and stops when cleared', async () => {
    const sound = await load();
    const log: string[] = [];
    sound.setAudioLog(log);
    sound.playSound('pickup');
    await touched(sound);
    const order: SoundName[] = ['pickup', 'clack', 'pickup', 'thud', 'tray', 'tok', 'knock', 'chime', 'win'];
    for (const name of order) {
      tick(1000);
      sound.playSound(name, { piece: 'q' });
    }
    expect(log).toEqual(order);

    sound.setAudioLog(null);
    tick(1000);
    sound.playSound('end');
    expect(log).toEqual(order);
  });
});
