import type { EngineLine } from '../chess/types';

/** How UCI strings reach an engine and how its lines come back. Browser: a classic Worker. Tests: Node. */
export interface EngineTransport {
  post(cmd: string): void;
  /** Register the one listener. Lines arrive one at a time, without newlines. */
  listen(onLine: (line: string) => void, onError: (err: unknown) => void): void;
  terminate(): void;
}

export type TransportFactory = () => EngineTransport;

export interface SearchRequest {
  fen: string;
  /** number of lines (MultiPV), default 1 */
  multipv?: number;
  depth: number;
  /** milliseconds; the search stops at whichever limit comes first */
  movetime: number;
  /** UCI_LimitStrength with this Elo, or full strength when absent */
  elo?: number;
  /** ask for win/draw/loss numbers */
  wdl?: boolean;
}

export interface SearchResult {
  fen: string;
  /** best line first; scores from the side to move in `fen` */
  lines: EngineLine[];
  /** null for `bestmove (none)` */
  bestmove: string | null;
  depth: number;
  timeMs: number;
}

export interface UciOption {
  name: string;
  type: string;
  default?: string;
  min?: number;
  max?: number;
}

export type ProfileName = 'quick' | 'facts' | 'deep' | 'puzzle';
