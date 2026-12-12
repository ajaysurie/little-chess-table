// Opening names (ECO lookup). Uses the full src/data/openings.json once loaded at startup,
// plus a small synchronous core map for the most famous move 1-4 openings so "What do I do now?"
// always names classic plays immediately.
import { fenKey, playUci, tryLoad } from './rules';
import { kidOpeningLine, openingFamily, openingIdea } from '../data/opening-ideas';

/** `{ "<first four FEN fields>": ["ECO", "Name"] }` as written by scripts/build-openings.ts. */
export type OpeningTable = Readonly<Record<string, readonly string[]>>;

export interface Opening {
  eco: string;
  name: string;
}

export interface NamedOpeningMove {
  eco: string;
  name: string;
  family: string;
  kidLine: string;
  grownupIdea?: string;
}

/** Synchronous fallback table for the most iconic move 1-4 openings before openings.json finishes loading. */
const CORE_OPENINGS: OpeningTable = {
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -': ['B00', "King's Pawn Opening"],
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -': ['A40', "Queen's Pawn Opening"],
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq -': ['A10', 'English Opening'],
  'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq -': ['A04', 'Réti Opening'],
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -': ['C40', "King's Knight Opening"],
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -': ['C50', 'Italian Game'],
  'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -': ['C50', 'Italian Game'],
  'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -': ['C60', 'Ruy Lopez'],
  'r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq -': ['C44', 'Scotch Game'],
  'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -': ['C42', "Petrov's Defense"],
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': ['B20', 'Sicilian Defense'],
  'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': ['C00', 'French Defense'],
  'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': ['B10', 'Caro-Kann Defense'],
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -': ['D06', "Queen's Gambit"],
  'rnbqkb1r/pppppppp/5n2/8/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq -': ['A45', 'London System'],
  'rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq -': ['C23', "Bishop's Opening"],
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq -': ['C25', 'Vienna Game'],
  'rnbqkbnr/pppp1ppp/8/4p3/4PP2/8/PPPP2PP/RNBQKBNR b KQkq -': ['C30', "King's Gambit"],
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq -': ['C46', 'Four Knights Game'],
};

let globalTable: OpeningTable = CORE_OPENINGS;

/** Registers the full ECO table once loaded asynchronously at startup. */
export function setOpeningTable(table: OpeningTable): void {
  globalTable = table;
}

export function getOpeningTable(): OpeningTable {
  return globalTable;
}

/**
 * The table key for a position. chess.js writes the en passant square only when a capture there is
 * legal, and the table was built with chess.js, so the FEN is normalised through it first.
 */
export function openingKey(fen: string): string {
  const chess = tryLoad(fen);
  return fenKey(chess ? chess.fen() : fen);
}

/** Exact opening lookup for one FEN, checking the loaded table first and falling back to CORE_OPENINGS. */
export function lookupOpening(fen: string, table: OpeningTable = globalTable): Opening | undefined {
  const key = openingKey(fen);
  const entry = Object.hasOwn(table, key) ? table[key] : Object.hasOwn(CORE_OPENINGS, key) ? CORE_OPENINGS[key] : undefined;
  if (!entry) return undefined;
  const [eco, name] = entry;
  return eco && name ? { eco, name } : undefined;
}

/** The deepest position of the game found in the table, or undefined. FENs run from the start onward. */
export function openingFor(fensAlongGame: readonly string[], table: OpeningTable = globalTable): Opening | undefined {
  for (let i = fensAlongGame.length - 1; i >= 0; i--) {
    const found = lookupOpening(fensAlongGame[i], table);
    if (found) return found;
  }
  return undefined;
}

/**
 * Checks whether playing `uci` from `fenBefore` enters a real named chess opening (first 10 moves).
 * Returns undefined if the move stays in the exact same opening name as `fenBefore` or isn't in book.
 */
export function openingAfterMove(fenBefore: string, uci: string, table: OpeningTable = globalTable): NamedOpeningMove | undefined {
  const moveNo = Number(fenBefore.split(' ')[5]) || 1;
  if (moveNo > 10) return undefined;
  const before = lookupOpening(fenBefore, table);
  const c = tryLoad(fenBefore);
  if (!c) return undefined;
  const played = playUci(c, uci);
  if (!played) return undefined;
  const after = lookupOpening(c.fen(), table);
  if (!after) return undefined;
  if (before && before.name === after.name) return undefined;
  const family = openingFamily(after.name);
  // Skip overly generic labels like "King's Pawn Game" when we already have a better tactical/concept reason,
  // UNLESS we have a rich curated line for it or it's a specific named family.
  const curatedKid = kidOpeningLine(after.name);
  const grownupIdea = openingIdea(after.name);
  const isGeneric = /^(?:King's Pawn Game|Queen's Pawn Game|Uncommon Opening|Irregular)$/i.test(family);
  if (isGeneric && !curatedKid) return undefined;
  const kidLine = curatedKid ?? `Play the ${family}! This is a classic chess opening move.`;
  return { eco: after.eco, name: after.name, family, kidLine, grownupIdea };
}
