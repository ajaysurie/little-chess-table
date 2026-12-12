// The app's access to its two engine workers (DESIGN.md 6.2, 9.6, trap 12). The workers are created once,
// in engines.ts, and started after the board's first paint: main.tsx calls startEngines() then. Game and
// coach code awaits whenEngines(), so a search asked for before the first paint simply waits for it.
import { getEngines } from './engines';
import type { Engines } from './engines';

let started: Engines | null = null;
let resolveStarted: (e: Engines) => void = () => {};
const startedPromise = new Promise<Engines>((resolve) => {
  resolveStarted = resolve;
});

/** Creates and starts both workers (once). Call it after the first paint. */
export function startEngines(): Engines {
  if (!started) {
    started = getEngines();
    resolveStarted(started);
  }
  return started;
}

/** The two workers, once they have been started. Never rejects. */
export function whenEngines(): Promise<Engines> {
  return startedPromise;
}

/** The workers if they have been started, else null. */
export function enginesIfStarted(): Engines | null {
  return started;
}

/** Resolves when both workers answered readyok, or were given up on. Never rejects. */
export const enginesReady: Promise<void> = startedPromise.then((e) => e.ready);

/** A promise that gives up after `ms`: resolves null instead of waiting longer. */
export function within<T>(p: Promise<T | null> | null, ms: number): Promise<T | null> {
  if (!p) return Promise.resolve(null);
  if (ms <= 0) return Promise.race([p, Promise.resolve(null)]);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}
