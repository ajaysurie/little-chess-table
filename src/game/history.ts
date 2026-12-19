// The live game as data: the start position, the player's colour and every ply, with pure helpers to
// play, undo, save as PGN, restore exactly (position, side to move, captured pieces: DESIGN.md 9.4), and
// read what the board needs (legal targets, check, the result, the captured piles). No React, no engine.
import { Chess } from '../chess/rules';
import type { Move } from '../chess/rules';
import { START_FEN, isPlayableFen, kingSquare, legalMoves, opposite, playUci, tryLoad, uciOf } from '../chess/rules';
import type { Color, PieceSymbol, Square } from '../chess/types';
import type { SavedGame } from './persistence';

export type Side = 'player' | 'opponent';

/** A piece as colour + letter, the same names as the piece files: 'wp', 'bn'. */
export type PieceCode = `${Color}${PieceSymbol}`;

export interface Ply {
  uci: string;
  san: string;
  by: Side;
  fenBefore: string;
  fenAfter: string;
  from: Square;
  to: Square;
  /** the piece taken (for en passant, the passed pawn) */
  captured?: PieceCode;
  castled: boolean;
  /** the opponent left a piece open on purpose (DESIGN.md 8.2) */
  gift?: boolean;
}

/** Who plays the other side: the computer, or a second person at the same screen. */
export type Opponent = 'computer' | 'friend';

export interface GameRecord {
  startFen: string;
  /** the near side: the one Ollie helps, in a friend game too */
  playerColour: Color;
  opponent: Opponent;
  seed: number;
  plies: Ply[];
}

export type ResultKind = 'checkmate' | 'stalemate' | 'draw';

export interface GameResult {
  kind: ResultKind;
  /** checkmate: who won */
  winner?: Side;
}

export function newRecord(startFen: string, playerColour: Color, seed: number, opponent: Opponent = 'computer'): GameRecord {
  return { startFen, playerColour, opponent, seed, plies: [] };
}

export function currentFen(rec: GameRecord): string {
  return rec.plies.length > 0 ? rec.plies[rec.plies.length - 1].fenAfter : rec.startFen;
}

export function turnOf(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}

function plyOf(m: Move, fenBefore: string, fenAfter: string, by: Side, gift?: boolean): Ply {
  const ply: Ply = {
    uci: uciOf(m),
    san: m.san,
    by,
    fenBefore,
    fenAfter,
    from: m.from,
    to: m.to,
    castled: m.isKingsideCastle() || m.isQueensideCastle(),
  };
  if (m.captured) ply.captured = `${opposite(m.color)}${m.captured}` as PieceCode;
  if (gift) ply.gift = true;
  return ply;
}

/** Plays a legal UCI move on the record. Null when the move is not legal in the current position. */
export function playOn(rec: GameRecord, uci: string, gift?: boolean): { record: GameRecord; ply: Ply } | null {
  const fenBefore = currentFen(rec);
  const chess = tryLoad(fenBefore);
  if (!chess) return null;
  const m = playUci(chess, uci);
  if (!m) return null;
  const by: Side = m.color === rec.playerColour ? 'player' : 'opponent';
  const ply = plyOf(m, fenBefore, chess.fen(), by, gift);
  return { record: { ...rec, plies: [...rec.plies, ply] }, ply };
}

/** The record without its last `n` plies. */
export function dropPlies(rec: GameRecord, n: number): GameRecord {
  return { ...rec, plies: rec.plies.slice(0, Math.max(0, rec.plies.length - n)) };
}

/**
 * How many plies a take back removes (DESIGN.md 4.4): the player's last move and the reply to it.
 * Zero when the player has not moved yet. Between two people it is always the last move alone.
 */
export function takeBackCount(rec: GameRecord): number {
  const plies = rec.plies;
  if (rec.opponent === 'friend') return Math.min(1, plies.length);
  let n = 0;
  for (let i = plies.length - 1; i >= 0; i--) {
    n++;
    if (plies[i].by === 'player') return n;
  }
  return 0;
}

/** PGN of the game so far; carries the SetUp and FEN headers when it did not start from the start position. */
export function toPgn(rec: GameRecord): string {
  const chess = tryLoad(rec.startFen) ?? new Chess();
  for (const p of rec.plies) {
    if (!playUci(chess, p.uci)) break;
  }
  return chess.pgn();
}

/** The saved form of a game (DESIGN.md 9.4). */
export function toSaved(rec: GameRecord, extra: Omit<SavedGame, 'pgn' | 'playerColour' | 'opponent' | 'seed'> = {}): SavedGame {
  return { ...extra, pgn: toPgn(rec), playerColour: rec.playerColour, opponent: rec.opponent, seed: rec.seed };
}

/**
 * Restores a saved game exactly: every ply replayed from its start position. Null when the PGN does not
 * load or a position in it could not be searched (DESIGN.md 9.7: the engine must never see such a FEN).
 * `giftPly` marks the opponent ply that was a gift.
 */
export function fromSaved(saved: SavedGame, giftPly?: number | null): GameRecord | null {
  const reader = new Chess();
  try {
    reader.loadPgn(saved.pgn);
  } catch {
    return null;
  }
  const moves = reader.history({ verbose: true });
  const startFen = moves.length > 0 ? moves[0].before : reader.fen();
  if (!isPlayableFen(startFen)) return null;
  const colour: Color = saved.playerColour === 'b' ? 'b' : 'w';
  const plies: Ply[] = [];
  for (const [i, m] of moves.entries()) {
    const by: Side = m.color === colour ? 'player' : 'opponent';
    plies.push(plyOf(m, m.before, m.after, by, giftPly === i && by === 'opponent'));
  }
  const opponent: Opponent = saved.opponent === 'friend' ? 'friend' : 'computer';
  const rec: GameRecord = { startFen, playerColour: colour, opponent, seed: Number.isFinite(saved.seed) ? saved.seed : 0, plies };
  return isPlayableFen(currentFen(rec)) ? rec : null;
}

/** Check, checkmate, stalemate and draws in one position. */
export function positionStatus(fen: string): { check: Square | null; result: ResultKind | null; turn: Color } {
  const chess = tryLoad(fen);
  if (!chess) return { check: null, result: null, turn: 'w' };
  const turn = chess.turn();
  const king = kingSquare(chess, turn);
  const inCheck = chess.inCheck();
  let result: ResultKind | null = null;
  if (chess.isCheckmate()) result = 'checkmate';
  else if (chess.isStalemate()) result = 'stalemate';
  else if (chess.isDraw()) result = 'draw';
  return { check: inCheck ? king : null, result, turn };
}

export interface Target {
  to: Square;
  capture: boolean;
}

const targetsCache = new Map<string, Map<Square, Target[]>>();

/** Legal targets of every piece of the side to move, keyed by its square (the four promotion choices share one). */
export function legalTargets(fen: string): Map<Square, Target[]> {
  let map = targetsCache.get(fen);
  if (map) return map;
  map = new Map();
  const chess = tryLoad(fen);
  if (chess) {
    for (const m of legalMoves(chess)) {
      const list = map.get(m.from) ?? [];
      if (!list.some((t) => t.to === m.to)) list.push({ to: m.to, capture: m.isCapture() });
      map.set(m.from, list);
    }
  }
  if (targetsCache.size > 48) targetsCache.clear();
  targetsCache.set(fen, map);
  return map;
}

/** A pawn move from `from` to `to` that would promote in this position. */
export function needsPromotion(fen: string, from: Square, to: Square): boolean {
  const chess = tryLoad(fen);
  return !!chess && chess.moves({ verbose: true, square: from }).some((m) => m.to === to && m.isPromotion());
}

const FULL: Readonly<Record<Exclude<PieceSymbol, 'k'>, number>> = { q: 1, r: 2, b: 2, n: 2, p: 8 };
const ORDER: readonly Exclude<PieceSymbol, 'k'>[] = ['q', 'r', 'b', 'n', 'p'];

/** Pieces of `color` missing from a position, as captured before the game began (most valuable first). */
function missingAtStart(chess: Chess, color: Color): PieceCode[] {
  const count: Record<string, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  for (const row of chess.board()) for (const p of row) if (p && p.color === color && p.type !== 'k') count[p.type]++;
  // a promoted piece stands for one of the missing pawns
  const promoted = ORDER.filter((t) => t !== 'p').reduce((sum, t) => sum + Math.max(0, count[t] - FULL[t]), 0);
  const out: PieceCode[] = [];
  for (const t of ORDER) {
    const missing = t === 'p' ? Math.max(0, FULL.p - count.p - promoted) : Math.max(0, FULL[t] - count[t]);
    for (let i = 0; i < missing; i++) out.push(`${color}${t}` as PieceCode);
  }
  return out;
}

/**
 * The two captured piles (DESIGN.md 2.1): pieces the player took and pieces the opponent took, in the
 * order they were taken. Pieces already missing from the start position count as taken before the
 * first move, by the other side.
 */
export function capturedPiles(rec: GameRecord): { byPlayer: PieceCode[]; byOpponent: PieceCode[] } {
  const start = tryLoad(rec.startFen);
  const player = rec.playerColour;
  const byPlayer: PieceCode[] = start && rec.startFen !== START_FEN ? missingAtStart(start, opposite(player)) : [];
  const byOpponent: PieceCode[] = start && rec.startFen !== START_FEN ? missingAtStart(start, player) : [];
  for (const p of rec.plies) {
    if (!p.captured) continue;
    if (p.by === 'player') byPlayer.push(p.captured);
    else byOpponent.push(p.captured);
  }
  return { byPlayer, byOpponent };
}
