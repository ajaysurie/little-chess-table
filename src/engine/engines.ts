// The app's two engine workers (DESIGN.md 6.2): created once, in this module, on the first
// getEngines() call (the app makes it after the first paint). Never in a React effect: strict mode
// would start them twice (9.7 trap 12).
import { createAnalyst } from './analyst';
import type { Analyst } from './analyst';
import { EngineWorker, workerTransport } from './EngineWorker';
import type { TransportFactory } from './types';

/** Copied to public/engine/ by scripts/copy-engine.mjs; a classic worker beside its wasm (trap 7). */
export const ENGINE_SCRIPT = 'engine/stockfish-19-lite-single.js';
export const ANALYST_HASH_MB = 32;
export const OPPONENT_HASH_MB = 16;

export interface Engines {
  /** full strength: coach facts, the nudge check, hints, the whisper bar, practice checks */
  analyst: EngineWorker;
  /** chooses the opponent's move; strength limits stay on this worker */
  opponent: EngineWorker;
  /** the analyst's profiles and cache */
  analystApi: Analyst;
  /** resolves when both workers answered readyok, or were given up on. Never rejects */
  ready: Promise<void>;
}

let engines: Engines | null = null;
let testFactory: TransportFactory | null = null;

function browserFactory(): TransportFactory {
  const url = import.meta.env.BASE_URL + ENGINE_SCRIPT;
  return () => workerTransport(url);
}

/** The two workers, created and started on the first call. Later calls return the same ones. */
export function getEngines(): Engines {
  if (!engines) {
    const factory = testFactory ?? browserFactory();
    const analyst = new EngineWorker('analyst', factory, { hash: ANALYST_HASH_MB });
    const opponent = new EngineWorker('opponent', factory, { hash: OPPONENT_HASH_MB });
    const ready = Promise.all([analyst.start(), opponent.start()]).then(() => undefined);
    engines = { analyst, opponent, analystApi: createAnalyst(analyst), ready };
  }
  return engines;
}

/** Stops both workers and forgets them; the next getEngines() starts new ones. */
export function disposeEngines(): void {
  if (!engines) return;
  engines.analyst.dispose();
  engines.opponent.dispose();
  engines = null;
}

/**
 * Tests: the transport for the next workers (the Node engine in unit tests). Disposes any running
 * workers first. Null goes back to the browser worker.
 */
export function setEngineFactoryForTests(factory: TransportFactory | null): void {
  disposeEngines();
  testFactory = factory;
}

// A dev hot update re-runs this module: stop the old workers instead of leaking them.
if (import.meta.hot) import.meta.hot.dispose(disposeEngines);
