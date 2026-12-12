// Position facts (DESIGN.md 6.5): one object per position, built from the rules, the exchange
// calculation, the tactic detectors and engine lines passed in. Pure: nothing here runs the engine.
// The coach renders every line from these fields and nothing else.
import type { Chess } from 'chess.js';
import type { Color, EngineLine, GamePhase, PositionFacts, Square } from './types';
import { capturesOnto, guards, inDanger } from './exchange';
import { isEndgameMaterial } from './endgame';
import { availableMotifs } from './motifs';
import { tryMoveFacts } from './purpose';
import { flipTurn, kingSquare, materialPoints, opposite, tryLoad } from './rules';

export interface FactsInput {
  fen: string;
  /** the side the coach talks to */
  player: Color;
  /** engine lines for `fen`, best first, scored from the side to move of `fen` (the facts profile) */
  lines?: readonly EngineLine[];
  /** the opponent's last move, played in `fenBefore`; `gift` when the opponent left a piece open on purpose */
  lastOpponentMove?: { fenBefore: string; uci: string; gift?: boolean };
  opening?: { eco: string; name: string };
}

const MINOR_HOME: readonly { square: Square; type: 'n' | 'b'; color: Color }[] = [
  { square: 'b1', type: 'n', color: 'w' },
  { square: 'g1', type: 'n', color: 'w' },
  { square: 'c1', type: 'b', color: 'w' },
  { square: 'f1', type: 'b', color: 'w' },
  { square: 'b8', type: 'n', color: 'b' },
  { square: 'g8', type: 'n', color: 'b' },
  { square: 'c8', type: 'b', color: 'b' },
  { square: 'f8', type: 'b', color: 'b' },
];

function fullMoveNumber(fen: string): number {
  const n = Number(fen.split(' ')[5]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * Opening: move 10 or earlier with most minor pieces still home (at least 4 of the 8).
 * Endgame: no queens, or 13 points or fewer of pieces on each side. Otherwise the middle.
 */
export function gamePhase(chess: Chess, moveNumber: number): GamePhase {
  const home = MINOR_HOME.filter((h) => {
    const p = chess.get(h.square);
    return p?.type === h.type && p.color === h.color;
  }).length;
  if (moveNumber <= 10 && home >= 4) return 'opening';
  if (isEndgameMaterial(chess)) return 'endgame';
  return 'middle';
}

/**
 * The other side's pieces that could legally capture the piece on `square` right now (pinned pieces
 * excluded), cheapest first. Empty when the owner is to move and in check. For the coach's attack arrows
 * on guarded pieces, which `PositionFacts.guards` does not carry.
 */
export function attackersOf(fen: string, square: Square): Square[] {
  const chess = tryLoad(fen);
  const piece = chess?.get(square);
  if (!chess || !piece) return [];
  let pos: Chess | null = chess;
  if (chess.turn() === piece.color) {
    const flipped = flipTurn(fen);
    pos = flipped ? tryLoad(flipped) : null;
  }
  return pos ? [...new Set(capturesOnto(pos, square).map((m) => m.from))] : [];
}

/** The player's pieces (not the king) that the other side could legally capture now, with their guards. */
function guardsOfAttacked(chess: Chess, fen: string, player: Color): Partial<Record<Square, Square[]>> {
  const out: Partial<Record<Square, Square[]>> = {};
  let pos: Chess | null = chess;
  if (chess.turn() === player) {
    const flipped = flipTurn(fen);
    pos = flipped ? tryLoad(flipped) : null;
  }
  if (!pos) return out;
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== player || p.type === 'k') continue;
      if (capturesOnto(pos, p.square).length > 0) out[p.square] = guards(fen, p.square);
    }
  }
  return out;
}

/**
 * Builds the facts for one position from the player's point of view. Engine scores in `best` and
 * `alternatives` are converted to the player's point of view. `motifs` holds the confirmed tactics the
 * player could play now (empty when it is not the player's turn). Throws when the FEN does not load.
 */
export function buildPositionFacts(input: FactsInput): PositionFacts {
  const { fen, player } = input;
  const chess = tryLoad(fen);
  if (!chess) throw new Error(`buildPositionFacts: cannot load ${fen}`);
  const other = opposite(player);
  const turn = chess.turn();
  const moveNumber = fullMoveNumber(fen);
  const king = kingSquare(chess, player);
  const sign = turn === player ? 1 : -1;
  const lines = input.lines ?? [];

  const facts: PositionFacts = {
    fen,
    player,
    turn,
    moveNumber,
    inCheck: !!king && chess.isAttacked(king, other),
    myDanger: inDanger(fen, player),
    myChances: inDanger(fen, other),
    guards: guardsOfAttacked(chess, fen, player),
    alternatives: lines.slice(1).map((l) => ({ uci: l.uci, san: l.san, scoreCp: sign * l.scoreCp })),
    motifs: turn === player ? availableMotifs(fen, lines, { confirmedOnly: true }) : [],
    material: { mine: materialPoints(chess, player), theirs: materialPoints(chess, other) },
    phase: gamePhase(chess, moveNumber),
  };
  const best = lines[0];
  if (best) facts.best = { uci: best.uci, san: best.san, scoreCp: sign * best.scoreCp, pv: best.pv, depth: best.depth };
  if (input.lastOpponentMove) {
    const { fenBefore, uci, gift } = input.lastOpponentMove;
    const mf = tryMoveFacts(fenBefore, uci, { gift: !!gift });
    if (mf) facts.lastOpponentMove = mf;
  }
  if (input.opening) facts.opening = input.opening;
  return facts;
}
