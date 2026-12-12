// Opening names (DESIGN.md 8.6). The table comes from src/data/openings.json, which the app loads on
// demand in Grown-Up Mode and passes in, so this module stays free of data.
import { fenKey, tryLoad } from './rules';

/** `{ "<first four FEN fields>": ["ECO", "Name"] }` as written by scripts/build-openings.ts. */
export type OpeningTable = Readonly<Record<string, readonly string[]>>;

export interface Opening {
  eco: string;
  name: string;
}

/**
 * The table key for a position. chess.js writes the en passant square only when a capture there is
 * legal, and the table was built with chess.js, so the FEN is normalised through it first.
 */
export function openingKey(fen: string): string {
  const chess = tryLoad(fen);
  return fenKey(chess ? chess.fen() : fen);
}

/** The deepest position of the game found in the table, or undefined. FENs run from the start onward. */
export function openingFor(fensAlongGame: readonly string[], table: OpeningTable): Opening | undefined {
  for (let i = fensAlongGame.length - 1; i >= 0; i--) {
    const key = openingKey(fensAlongGame[i]);
    if (!Object.hasOwn(table, key)) continue;
    const [eco, name] = table[key];
    if (eco && name) return { eco, name };
  }
  return undefined;
}
