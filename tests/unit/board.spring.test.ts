import { afterEach, describe, expect, it } from 'vitest';
import { SPRINGS, runSpring, runTween, stepSpring } from '../../src/board/spring';
import type { SpringConfig } from '../../src/board/spring';
import { setFastMotion } from '../../src/board/motion';

/** ms until a spring released `dist` px from its target first comes within 2px (the clack) */
function landingMs(cfg: SpringConfig, dist: number): number {
  const x = [dist];
  const v = [0];
  for (let t = 1; t <= 3000; t++) {
    stepSpring(x, v, [0], cfg, 0.001);
    if (Math.abs(x[0]) <= 2) return t;
  }
  return Infinity;
}

function peakOvershoot(cfg: SpringConfig, dist: number): number {
  const x = [dist];
  const v = [0];
  let worst = 0;
  for (let t = 0; t < 2000; t++) {
    stepSpring(x, v, [0], cfg, 0.001);
    worst = Math.min(worst, x[0]);
  }
  return -worst;
}

afterEach(() => setFastMotion(false));

describe('spring timings (DESIGN.md 3.7), one square of 91px', () => {
  it('drop on a legal square lands in about 180 ms', () => {
    expect(landingMs(SPRINGS.drop, 91)).toBeGreaterThan(110);
    expect(landingMs(SPRINGS.drop, 91)).toBeLessThan(220);
  });

  it('return home lands in about 260 ms', () => {
    const ms = landingMs(SPRINGS.home, 91);
    expect(ms).toBeGreaterThan(150);
    expect(ms).toBeLessThan(300);
  });

  it('a glide lands in about 320 ms without a visible overshoot', () => {
    const ms = landingMs(SPRINGS.glide, 91);
    expect(ms).toBeGreaterThan(240);
    expect(ms).toBeLessThan(360);
    expect(peakOvershoot(SPRINGS.glide, 91)).toBeLessThan(0.5);
  });

  it('a new-game glide takes about 520 ms', () => {
    const ms = landingMs(SPRINGS.setup, 91);
    expect(ms).toBeGreaterThan(450);
    expect(ms).toBeLessThan(600);
  });

  it('pick up reaches its 6px rise quickly', () => {
    expect(landingMs(SPRINGS.pickup, 6)).toBeLessThan(120);
  });

  it('stays stable through a long, dropped frame', () => {
    const x = [300];
    const v = [0];
    stepSpring(x, v, [0], SPRINGS.pickup, 0.25);
    expect(Math.abs(x[0])).toBeLessThan(300);
    stepSpring(x, v, [0], SPRINGS.pickup, 2);
    expect(Math.abs(x[0])).toBeLessThan(0.01);
  });
});

describe('runSpring', () => {
  it('reports values, fires the landing callback once within 2px, then rests on the target', async () => {
    const seen: number[] = [];
    let landed = 0;
    await new Promise<void>((resolve) => {
      runSpring({
        from: [91, 0],
        to: [0, 0],
        config: SPRINGS.drop,
        onUpdate: (x) => seen.push(x[0]),
        near: { within: 2, dims: 2, onNear: () => landed++ },
        onRest: resolve,
      });
    });
    expect(landed).toBe(1);
    expect(seen.length).toBeGreaterThan(5);
    expect(seen[seen.length - 1]).toBe(0);
  });

  it('fast mode finishes in one frame', async () => {
    setFastMotion(true);
    const seen: (readonly number[])[] = [];
    let landed = false;
    await new Promise<void>((resolve) => {
      runSpring({
        from: [300, 10],
        to: [0, 0],
        config: SPRINGS.setup,
        delayMs: 500,
        onUpdate: (x) => seen.push([...x]),
        near: { within: 2, onNear: () => (landed = true) },
        onRest: resolve,
      });
    });
    expect(seen).toEqual([[0, 0]]);
    expect(landed).toBe(true);
  });

  it('can be stopped and retargeted', async () => {
    const values: number[] = [];
    await new Promise<void>((resolve) => {
      const h = runSpring({
        from: [0],
        to: [100],
        config: SPRINGS.glide,
        onUpdate: (x) => values.push(x[0]),
        onRest: resolve,
      });
      h.retarget([-20], SPRINGS.drop);
    });
    expect(values[values.length - 1]).toBe(-20);
  });

  it('a tween runs 0 to 1 over its duration', async () => {
    const t: number[] = [];
    const started = performance.now();
    await new Promise<void>((resolve) => runTween({ durationMs: 140, onUpdate: (v) => t.push(v), onDone: resolve }));
    expect(t[t.length - 1]).toBe(1);
    expect(performance.now() - started).toBeGreaterThanOrEqual(120);
  });
});
