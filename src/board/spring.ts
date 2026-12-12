// One spring drives every piece (DESIGN.md 3.7): semi-implicit Euler, unit mass, on one shared
// requestAnimationFrame loop. Values are vectors so a position and a lift can share one spring.
import { motionPrefs } from './motion';

export interface SpringConfig {
  /** stiffness */
  k: number;
  /** damping */
  c: number;
}

export const SPRINGS = {
  /** pick up: scale 1 -> 1.12, rise 6px */
  pickup: { k: 600, c: 38 },
  /** drop on a legal square, about 180 ms */
  drop: { k: 520, c: 34 },
  /** return home, about 260 ms */
  home: { k: 380, c: 30 },
  /** tap move and opponent move, about 320 ms */
  glide: { k: 260, c: 28 },
  /** new game: every piece glides home in about 520 ms */
  setup: { k: 80, c: 16 },
  /** the coach card growing upward */
  card: { k: 300, c: 30 },
} as const satisfies Record<string, SpringConfig>;

/** longest integration step; frames longer than this are split so stiff springs stay stable */
const MAX_STEP = 1 / 240;
/** a stalled tab resumes the motion instead of jumping */
const MAX_FRAME = 0.064;

/** Advance values `x` with velocities `v` toward `target` by `dt` seconds, in place. */
export function stepSpring(x: number[], v: number[], target: readonly number[], cfg: SpringConfig, dt: number): void {
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(MAX_STEP, left);
    for (let i = 0; i < x.length; i++) {
      v[i] += (-cfg.k * (x[i] - target[i]) - cfg.c * v[i]) * h;
      x[i] += v[i] * h;
    }
    left -= h;
  }
}

/** close enough to stop: within 0.02 of the target and nearly still */
export function atRest(x: readonly number[], v: readonly number[], target: readonly number[]): boolean {
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i] - target[i]) > 0.02 || Math.abs(v[i]) > 0.5) return false;
  }
  return true;
}

// ---- one shared frame loop ----

type Tick = (dt: number) => boolean;
const ticks = new Set<Tick>();
let frameId = 0;
let last = 0;

const raf: (cb: (t: number) => void) => number =
  typeof requestAnimationFrame === 'function'
    ? (cb) => requestAnimationFrame(cb)
    : (cb) => setTimeout(() => cb(performance.now()), 16) as unknown as number;

function loop(now: number): void {
  const dt = last ? Math.min(MAX_FRAME, Math.max(0, (now - last) / 1000)) : 1 / 60;
  last = now;
  for (const tick of [...ticks]) {
    if (!tick(dt)) ticks.delete(tick);
  }
  frameId = ticks.size ? raf(loop) : 0;
  if (!frameId) last = 0;
}

/** Run `tick` every frame until it returns false or the returned function is called. */
export function addTick(tick: Tick): () => void {
  ticks.add(tick);
  if (!frameId) frameId = raf(loop);
  return () => {
    ticks.delete(tick);
  };
}

export interface SpringHandle {
  stop(): void;
  /** aim at a new target from where the spring is now, keeping its velocity */
  retarget(to: readonly number[], config?: SpringConfig): void;
  readonly running: boolean;
}

export interface SpringOptions {
  from: readonly number[];
  to: readonly number[];
  config: SpringConfig;
  velocity?: readonly number[];
  delayMs?: number;
  onUpdate(x: readonly number[]): void;
  /** fires once, the first time the first `dims` values come within `within` of the target */
  near?: { within: number; dims?: number; onNear(): void };
  onRest?(): void;
}

export function runSpring(opts: SpringOptions): SpringHandle {
  const x = [...opts.from];
  const v = opts.velocity ? [...opts.velocity] : x.map(() => 0);
  let target = [...opts.to];
  let cfg = opts.config;
  let wait = (opts.delayMs ?? 0) / 1000;
  let nearDone = !opts.near;
  let running = true;

  const checkNear = () => {
    if (nearDone || !opts.near) return;
    const dims = opts.near.dims ?? x.length;
    let d2 = 0;
    for (let i = 0; i < dims; i++) d2 += (x[i] - target[i]) ** 2;
    if (Math.sqrt(d2) <= opts.near.within) {
      nearDone = true;
      opts.near.onNear();
    }
  };

  const finish = () => {
    for (let i = 0; i < x.length; i++) {
      x[i] = target[i];
      v[i] = 0;
    }
    opts.onUpdate(x);
    checkNear();
    running = false;
    opts.onRest?.();
  };

  const remove = addTick((dt) => {
    if (!running) return false;
    if (wait > 0 && !motionPrefs.fast) {
      wait -= dt;
      if (wait > 0) return true;
    }
    if (motionPrefs.fast) {
      finish();
      return false;
    }
    stepSpring(x, v, target, cfg, dt);
    if (atRest(x, v, target)) {
      finish();
      return false;
    }
    opts.onUpdate(x);
    checkNear();
    return true;
  });

  return {
    stop() {
      running = false;
      remove();
    },
    retarget(to, config) {
      target = [...to];
      if (config) cfg = config;
    },
    get running() {
      return running;
    },
  };
}

export type Ease = (t: number) => number;
export const easeOut: Ease = (t) => 1 - (1 - t) ** 3;
export const easeInOut: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** A timed 0 -> 1 progress for fades that the spec gives in milliseconds. */
export function runTween(opts: {
  durationMs: number;
  delayMs?: number;
  ease?: Ease;
  onUpdate(t: number): void;
  onDone?(): void;
}): { stop(): void } {
  let elapsed = -(opts.delayMs ?? 0) / 1000;
  const total = Math.max(0.001, opts.durationMs / 1000);
  const ease = opts.ease ?? easeOut;
  let running = true;
  const remove = addTick((dt) => {
    if (!running) return false;
    elapsed = motionPrefs.fast ? total : elapsed + dt;
    if (elapsed < 0) return true;
    const t = motionPrefs.fast ? 1 : Math.min(1, elapsed / total);
    opts.onUpdate(ease(t));
    if (t >= 1) {
      running = false;
      opts.onDone?.();
      return false;
    }
    return true;
  });
  return {
    stop() {
      running = false;
      remove();
    },
  };
}
