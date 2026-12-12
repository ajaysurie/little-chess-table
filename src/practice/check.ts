// Answer checks for Protect Your Pieces (DESIGN.md 8.4). Every check tests the rule on the position,
// never one stored answer, so any right move counts. The player is always the side to move in the FEN.
import type { Chess, Move } from 'chess.js';
import { captureGain, capturesOnto, inDanger, threatsIn } from '../chess/exchange';
import { parseUci, tryLoad, uciOf } from '../chess/rules';
import { PIECE_NAME, PIECE_VALUE } from '../chess/types';
import type { Square } from '../chess/types';
import type { PracticePosition } from './types';

/** Take is right only for a capture that wins at least this much (a minor piece). */
export const TAKE_MIN_GAIN = 3;

export type PracticeAnswer =
  | { kind: 'tap'; square: Square }
  | { kind: 'move'; uci: string }
  | { kind: 'safe'; safe: boolean };

export interface BoardLine {
  from: Square;
  to: Square;
}

export interface HelpMove extends BoardLine {
  uci: string;
}

/** The other side's reply that shows why a move did not work. */
export interface Refutation extends BoardLine {
  /** the piece it takes; absent for a mate */
  victim?: Square;
  mate: boolean;
}

export interface PracticeLine {
  lineId: string;
  slots: Record<string, string>;
}

export interface ScoredCapture {
  move: Move;
  gain: number;
}

// ---------------------------------------------------------------- rule primitives

/** The legal move a UCI string names (a promotion without a letter means a queen), or null. */
export function legalMove(chess: Chess, uci: string): Move | null {
  const p = parseUci(uci);
  if (!p) return null;
  const moves = chess.moves({ verbose: true, square: p.from }).filter((m) => m.to === p.to);
  return moves.find((m) => (p.promotion ? m.promotion === p.promotion : !m.promotion || m.promotion === 'q')) ?? null;
}

export function playMove(chess: Chess, m: Move): void {
  chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
}

/** The side to move could give checkmate right now. */
function hasMateInOne(chess: Chess): boolean {
  return chess.moves().some((san) => san.endsWith('#'));
}

/** After `m`, the other side has no capture with gain >= 1 and no mate in 1: the Save rule. */
export function savesEverything(chess: Chess, m: Move): boolean {
  playMove(chess, m);
  const ok = threatsIn(chess).length === 0 && !hasMateInOne(chess);
  chess.undo();
  return ok;
}

/** The side to move's captures onto `square` with their exchange gain, best gain first. */
export function scoredCaptures(chess: Chess, square: Square): ScoredCapture[] {
  return capturesOnto(chess, square)
    .map((move) => ({ move, gain: captureGain(chess, move) }))
    .sort((a, b) => b.gain - a.gain || PIECE_VALUE[a.move.piece] - PIECE_VALUE[b.move.piece]);
}

/** What the other side could do to the moved piece right after `m`, best capture first. */
function landingCaptures(chess: Chess, m: Move): ScoredCapture[] {
  playMove(chess, m);
  const caps = scoredCaptures(chess, m.to);
  chess.undo();
  return caps;
}

/** The moved piece is not in danger where it lands. */
function landsSafely(chess: Chess, m: Move): boolean {
  const best = landingCaptures(chess, m)[0];
  return !best || best.gain < 1;
}

/** The side to move's pieces the other side could win now, as victim squares. Empty while in check. */
export function dangerSquares(fen: string): Square[] {
  const c = tryLoad(fen);
  if (!c) return [];
  return [...new Set(inDanger(fen, c.turn()).map((t) => t.victimSquare))];
}

export function isSavingMove(fen: string, uci: string): boolean {
  const c = tryLoad(fen);
  const m = c ? legalMove(c, uci) : null;
  return c !== null && m !== null && savesEverything(c, m);
}

/** Safe or not: would the piece be safe on `to`? null when from-to is not a legal move. */
export function isLandingSafe(fen: string, from: Square, to: Square): boolean | null {
  const c = tryLoad(fen);
  const m = c ? legalMove(c, from + to) : null;
  return c && m ? landsSafely(c, m) : null;
}

// ---------------------------------------------------------------- answer checks per type

/** Spot: the tapped square holds one of his pieces that is in danger. */
export function checkSpot(position: PracticePosition, square: Square): boolean {
  return dangerSquares(position.fen).includes(square);
}

/** Save and Spot and save: afterwards the other side can win nothing and has no mate in 1. */
export function checkSave(position: PracticePosition, uci: string): boolean {
  return isSavingMove(position.fen, uci);
}

/** Take: the move is a capture with gain 3 or more. */
export function checkTake(position: PracticePosition, uci: string): boolean {
  const c = tryLoad(position.fen);
  const m = c ? legalMove(c, uci) : null;
  return c !== null && m !== null && m.isCapture() && captureGain(c, m) >= TAKE_MIN_GAIN;
}

/** Safe or not: his answer matches the exchange calculation on the position after the shown move. */
export function checkSafeOrNot(position: PracticePosition, saidSafe: boolean): boolean {
  const shown = position.shownMove;
  if (!shown) return false;
  const safe = isLandingSafe(position.fen, shown.from, shown.to);
  return safe !== null && safe === saidSafe;
}

/** Find the safe square: he moved the named piece, and it is not in danger where it lands. */
export function checkFindSafe(position: PracticePosition, uci: string): boolean {
  const c = tryLoad(position.fen);
  const m = c ? legalMove(c, uci) : null;
  return c !== null && m !== null && m.from === position.piece && landsSafely(c, m);
}

/** A move answer for the move types (Save, Spot and save, Take, Find the safe square). */
export function checkMove(position: PracticePosition, uci: string): boolean {
  switch (position.type) {
    case 'save':
    case 'spot-save':
      return checkSave(position, uci);
    case 'take':
      return checkTake(position, uci);
    case 'find-safe':
      return checkFindSafe(position, uci);
    default:
      return false;
  }
}

export function checkAnswer(position: PracticePosition, answer: PracticeAnswer): boolean {
  switch (answer.kind) {
    case 'tap':
      return position.type === 'spot' && checkSpot(position, answer.square);
    case 'move':
      return checkMove(position, answer.uci);
    case 'safe':
      return position.type === 'safe-or-not' && checkSafeOrNot(position, answer.safe);
  }
}

// ---------------------------------------------------------------- help ladder

/** One right move for the "after 4 tries" idea arrow. Null for Spot and Safe or not (no move). */
export function helpMove(position: PracticePosition): HelpMove | null {
  const c = tryLoad(position.fen);
  if (!c) return null;
  let pick: Move | undefined;
  switch (position.type) {
    case 'save':
    case 'spot-save': {
      const victim = position.piece ?? dangerSquares(position.fen)[0];
      // easiest to understand first: walk the piece to an untouched square, then any safe walk, then the rest
      const rank = (m: Move): number => {
        if (m.from !== victim) return m.isCapture() ? 2 : 3;
        return landingCaptures(c, m).length === 0 ? 0 : 1;
      };
      pick = c
        .moves({ verbose: true })
        .filter((m) => savesEverything(c, m))
        .map((m) => ({ m, r: rank(m) }))
        .sort((a, b) => a.r - b.r)[0]?.m;
      break;
    }
    case 'take': {
      const best = threatsIn(c).find((t) => t.gain >= TAKE_MIN_GAIN);
      pick = best ? (legalMove(c, best.from + best.to) ?? undefined) : undefined;
      break;
    }
    case 'find-safe': {
      if (!position.piece) return null;
      const safe = c.moves({ verbose: true, square: position.piece }).filter((m) => landsSafely(c, m));
      pick = safe.find((m) => landingCaptures(c, m).length === 0) ?? safe[0];
      break;
    }
    default:
      return null;
  }
  return pick ? { from: pick.from, to: pick.to, uci: uciOf(pick) } : null;
}

/** A right answer of the kind the type asks for: the piece to tap, the move, or Safe / Not safe. */
export function helpAnswer(position: PracticePosition): PracticeAnswer | null {
  if (position.type === 'spot') {
    const square = dangerSquares(position.fen)[0];
    return square ? { kind: 'tap', square } : null;
  }
  if (position.type === 'safe-or-not') {
    const s = position.shownMove;
    const safe = s ? isLandingSafe(position.fen, s.from, s.to) : null;
    return safe === null ? null : { kind: 'safe', safe };
  }
  const move = helpMove(position);
  return move ? { kind: 'move', uci: move.uci } : null;
}

/**
 * The attacker's line for the "after 2 tries" attack arrow: from the piece that can take to what it
 * takes. For Find the safe square pass his last try, so the arrow explains that square.
 */
export function attackerLine(position: PracticePosition, triedUci?: string): BoardLine | null {
  const c = tryLoad(position.fen);
  if (!c) return null;
  switch (position.type) {
    case 'spot':
    case 'save':
    case 'spot-save': {
      const threats = inDanger(position.fen, c.turn());
      const t = threats.find((x) => x.victimSquare === position.piece) ?? threats[0];
      return t ? { from: t.from, to: t.victimSquare } : null;
    }
    case 'take': {
      const t = threatsIn(c).find((x) => x.gain >= TAKE_MIN_GAIN);
      return t ? { from: t.from, to: t.victimSquare } : null;
    }
    case 'safe-or-not': {
      const s = position.shownMove;
      const m = s ? legalMove(c, s.from + s.to) : null;
      const cap = m ? landingCaptures(c, m)[0] : undefined;
      return m && cap ? { from: cap.move.from, to: m.to } : null;
    }
    case 'find-safe': {
      if (!position.piece) return null;
      const tried = triedUci ? legalMove(c, triedUci) : null;
      const moves = c.moves({ verbose: true, square: position.piece });
      const order = tried && tried.from === position.piece ? [tried, ...moves] : moves;
      for (const m of order) {
        const cap = landingCaptures(c, m)[0];
        if (cap && cap.gain >= 1) return { from: cap.move.from, to: m.to };
      }
      return null;
    }
  }
}

/**
 * The other side's best answer to a move that did not work, for the ghost capture: a capture of the
 * piece that just moved, else of the named piece, else the biggest win, else a mate in 1.
 */
export function refutation(position: PracticePosition, uci: string): Refutation | null {
  const c = tryLoad(position.fen);
  const m = c ? legalMove(c, uci) : null;
  if (!c || !m) return null;
  playMove(c, m);
  const threats = threatsIn(c);
  const t = threats.find((x) => x.victimSquare === m.to) ?? threats.find((x) => x.victimSquare === position.piece) ?? threats[0];
  if (t) return { from: t.from, to: t.to, victim: t.victimSquare, mate: false };
  const mate = c.moves({ verbose: true }).find((x) => x.san.endsWith('#'));
  return mate ? { from: mate.from, to: mate.to, mate: true } : null;
}

// ---------------------------------------------------------------- lines

/** The fixed lines that present a position (Appendix B), with their slots. */
export function practiceLines(position: PracticePosition): PracticeLine[] {
  const lines: PracticeLine[] = [];
  if (position.fromOwnGame) lines.push({ lineId: 'practice.own', slots: {} });
  const named = position.type === 'save' || position.type === 'safe-or-not' || position.type === 'find-safe';
  const piece = named && position.piece ? tryLoad(position.fen)?.get(position.piece) : undefined;
  lines.push({ lineId: `practice.${position.type}`, slots: piece ? { piece: PIECE_NAME[piece.type] } : {} });
  return lines;
}
