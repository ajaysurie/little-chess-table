// The analyst worker's search profiles (DESIGN.md 6.3), a bounded cache by position, and the order
// searches run in. The analyst always searches at full strength: it never sends an Elo.
//
// The analyst keeps its own queue and gives the worker one search at a time ({supersede: false}), so
// it can put urgent work first and drop work that went stale:
// - order: quick (the nudge check), then facts, then puzzle (practice), then deep (Grown-Up extras);
//   a running search is never interrupted for a search that is still wanted;
// - a quick search of P1 never cancels the facts search of P0 that the nudge compares it with;
// - a facts search starts a player turn: searches for other positions are stale (practice puzzles
//   excepted) and are dropped, or stopped if running;
// - a quick search drops other quick and deep searches for other positions; a deep search drops
//   other deep searches for other positions.
import { fenKey } from '../chess/rules';
import type { Color } from '../chess/types';
import type { EngineWorker } from './EngineWorker';
import type { ProfileName, SearchResult } from './types';

export interface AnalystProfile {
  /** lines (MultiPV) */
  multipv: number;
  depth: number;
  movetime: number;
  /** UCI_ShowWDL */
  wdl: boolean;
  /** results are kept by position */
  cached: boolean;
}

export const ANALYST_PROFILES: Readonly<Record<ProfileName, AnalystProfile>> = {
  quick: { multipv: 1, depth: 10, movetime: 400, wdl: false, cached: false },
  facts: { multipv: 3, depth: 12, movetime: 700, wdl: false, cached: true },
  deep: { multipv: 3, depth: 16, movetime: 1500, wdl: true, cached: true },
  puzzle: { multipv: 1, depth: 10, movetime: 400, wdl: false, cached: false },
};

export const ANALYST_CACHE_SIZE = 200;

const PRIORITY: Readonly<Record<ProfileName, number>> = { quick: 0, facts: 1, puzzle: 2, deep: 3 };

/** What the analyst needs from its worker. EngineWorker fits. */
export type AnalystWorker = Pick<EngineWorker, 'search' | 'cancelAll'>;

export interface Analyst {
  /**
   * Searches `fen` with a profile. facts and deep answer from the cache when they can, and the same
   * search already queued or running is shared. Resolves null when the search went stale (see the
   * order above) or was cancelled, or when the engine is down.
   */
  analyse(fen: string, profile: ProfileName): Promise<SearchResult | null>;
  /** The queued or running search for this position and profile, or a cached result; null when neither. */
  pending(fen: string, profile: ProfileName): Promise<SearchResult | null> | null;
  /** The cached result (facts and deep only), or null. */
  cached(fen: string, profile: ProfileName): SearchResult | null;
  /** Drops every queued search and stops the running one; they resolve null. The cache stays. */
  cancel(): void;
}

interface Flight {
  key: string;
  fen: string;
  profile: ProfileName;
  /** fenKey of the searched position */
  position: string;
  order: number;
  promise: Promise<SearchResult | null>;
  resolve: (r: SearchResult | null) => void;
  /** resolved already (stale or cancelled); a late engine answer only fills the cache */
  settled: boolean;
}

/** Whether `incoming` makes `f`, a search for another position, stale. */
function staleFor(f: Flight, incoming: ProfileName): boolean {
  if (f.profile === 'puzzle' || incoming === 'puzzle') return false;
  if (incoming === 'facts') return true;
  if (incoming === 'quick') return f.profile !== 'facts';
  return f.profile === 'deep';
}

export function createAnalyst(worker: AnalystWorker, opts: { cacheSize?: number } = {}): Analyst {
  const cacheSize = Math.max(1, opts.cacheSize ?? ANALYST_CACHE_SIZE);
  const cache = new Map<string, SearchResult>();
  let queue: Flight[] = [];
  let running: Flight | null = null;
  let pumpQueued = false;
  let arrivals = 0;
  const keyOf = (fen: string, profile: ProfileName): string => `${profile} ${fenKey(fen)}`;

  const remember = (key: string, r: SearchResult): void => {
    cache.delete(key);
    cache.set(key, r);
    while (cache.size > cacheSize) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  };

  const cached = (fen: string, profile: ProfileName): SearchResult | null => {
    if (!ANALYST_PROFILES[profile].cached) return null;
    const key = keyOf(fen, profile);
    const hit = cache.get(key);
    if (!hit) return null;
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  };

  const settle = (f: Flight, r: SearchResult | null): void => {
    if (f.settled) return;
    f.settled = true;
    f.resolve(r);
  };

  const find = (key: string): Flight | null => {
    if (running && running.key === key && !running.settled) return running;
    return queue.find((f) => f.key === key) ?? null;
  };

  const dropStale = (profile: ProfileName, position: string): void => {
    const stale = (f: Flight): boolean => f.position !== position && staleFor(f, profile);
    for (const f of queue.filter(stale)) settle(f, null);
    queue = queue.filter((f) => !stale(f));
    if (running && !running.settled && stale(running)) {
      settle(running, null);
      worker.cancelAll();
    }
  };

  // One search in the worker at a time. Requests made in the same tick are sorted before the first starts.
  const pump = (): void => {
    if (running || queue.length === 0) return;
    queue.sort((a, b) => PRIORITY[a.profile] - PRIORITY[b.profile] || a.order - b.order);
    const f = queue.shift() as Flight;
    running = f;
    const spec = ANALYST_PROFILES[f.profile];
    void worker
      .search(
        {
          fen: f.fen,
          multipv: spec.multipv,
          depth: spec.depth,
          movetime: spec.movetime,
          ...(spec.wdl ? { wdl: true } : {}),
        },
        { supersede: false },
      )
      .then((r) => {
        if (running === f) running = null;
        if (r && spec.cached) remember(f.key, r);
        settle(f, r);
        pump();
      });
  };
  const schedulePump = (): void => {
    if (pumpQueued) return;
    pumpQueued = true;
    queueMicrotask(() => {
      pumpQueued = false;
      pump();
    });
  };

  const analyse = (fen: string, profile: ProfileName): Promise<SearchResult | null> => {
    const position = fenKey(fen);
    dropStale(profile, position);
    const hit = cached(fen, profile);
    if (hit) return Promise.resolve(hit);
    const key = keyOf(fen, profile);
    const existing = find(key);
    if (existing) return existing.promise;
    let resolve: (r: SearchResult | null) => void = () => {};
    const promise = new Promise<SearchResult | null>((res) => {
      resolve = res;
    });
    queue.push({ key, fen, profile, position, order: arrivals++, promise, resolve, settled: false });
    schedulePump();
    return promise;
  };

  const pending = (fen: string, profile: ProfileName): Promise<SearchResult | null> | null => {
    const f = find(keyOf(fen, profile));
    if (f) return f.promise;
    const hit = cached(fen, profile);
    return hit ? Promise.resolve(hit) : null;
  };

  const cancel = (): void => {
    for (const f of queue) settle(f, null);
    queue = [];
    if (running && !running.settled) {
      settle(running, null);
      worker.cancelAll();
    }
  };

  return { analyse, pending, cached, cancel };
}

/** Score of the best line, from the side to move of the searched position. Null without lines. */
export function bestScore(result: SearchResult | null | undefined): number | null {
  return result?.lines[0]?.scoreCp ?? null;
}

/** Score of the line that starts with `uci`, from the side to move. Null when no line starts with it. */
export function scoreOfMove(result: SearchResult | null | undefined, uci: string): number | null {
  return result?.lines.find((l) => l.uci === uci)?.scoreCp ?? null;
}

/** A score from the side to move, seen by `player`: flipped when the other side is to move (9.7 trap 11). */
export function toPlayerView(cp: number, sideToMove: Color, player: Color): number {
  return sideToMove === player ? cp : -cp;
}

/** The side to move in a FEN. */
export function turnOf(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}

/** The best score of a result seen by `player`, or null. For the nudge: drop = playerScore(P0) - playerScore(P1). */
export function playerScore(result: SearchResult | null | undefined, player: Color): number | null {
  const s = bestScore(result);
  return result && s !== null ? toPlayerView(s, turnOf(result.fen), player) : null;
}
