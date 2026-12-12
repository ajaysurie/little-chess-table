// Why a move was played (DESIGN.md 6.5, "Why the opponent moved there"). Ten tests in order; every
// one that is true is kept, and the first is the one the coach says. Each purpose comes with the
// squares the coach needs to draw it.
import type { Chess, Move } from 'chess.js';
import type { Color, MoveFacts, Purpose, PurposeDetail, Square, Threat } from './types';
import { captureGain, capturesOnto, inDanger, threatsIn } from './exchange';
import { capturedSquare, uncoveredLines } from './motifs';
import { kingSquare, opposite, parseUci, rankIndex, tryLoad, uciOf } from './rules';

const CENTRE: ReadonlySet<string> = new Set(['d4', 'e4', 'd5', 'e5']);

/** "In the first 12 moves" (test 9). */
const EARLY_MOVES = 12;

export interface MoveFactsOptions {
  /** the opponent left a piece open on purpose (DESIGN.md 8.2) */
  gift?: boolean;
}

function fullMoveNumber(fen: string): number {
  const n = Number(fen.split(' ')[5]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function backRank(c: Color): number {
  return c === 'w' ? 0 : 7;
}

function findLegal(chess: Chess, uci: string): Move | undefined {
  const p = parseUci(uci);
  if (!p) return undefined;
  return chess
    .moves({ verbose: true, square: p.from })
    .find((m) => m.to === p.to && (p.promotion ? m.promotion === p.promotion : !m.promotion));
}

function hasVictim(list: readonly Threat[], square: Square): boolean {
  return list.some((t) => t.victimSquare === square);
}

/**
 * Facts about one move: what it did and why it was played (purposes in spec order, with one detail per
 * purpose). The mover is the side to move in `fenBefore`; "the other side" is the one that answers.
 *
 * Detail squares per purpose:
 * - gift: the open piece (victimSquare, target ring) and the capture that wins it (from -> to)
 * - gave-check: checking piece (from) -> king (to, victimSquare)
 * - took-free-piece, traded, took-piece: the move (from -> to); the captured piece at victimSquare
 * - moved-out-of-danger, castled, promoted, developed, took-centre, improved-piece: the move (from -> to)
 * - attacks-free-piece, attacks-piece: attack arrow from the attacker (from) to the victim (to, victimSquare)
 * - guards-piece: guard line from the moved piece (from) to the piece now safe (to, guardSquare/guardPiece)
 * - opened-line: the line piece behind (behindSquare, from) to what it now reaches (to, victimSquare)
 * The promotion piece is MoveFacts.promotion.
 *
 * Throws on an illegal move; use tryMoveFacts when the move is not known to be legal.
 */
export function moveFacts(fenBefore: string, uci: string, opts: MoveFactsOptions = {}): MoveFacts {
  const facts = tryMoveFacts(fenBefore, uci, opts);
  if (!facts) throw new Error(`moveFacts: ${uci} is not legal in ${fenBefore}`);
  return facts;
}

/** moveFacts, or null when the FEN does not load or the move is not legal there. */
export function tryMoveFacts(fenBefore: string, uci: string, opts: MoveFactsOptions = {}): MoveFacts | null {
  const chess = tryLoad(fenBefore);
  if (!chess) return null;
  const legal = findLegal(chess, uci);
  if (!legal) return null;
  const mover = chess.turn();
  const other = opposite(mover);

  // before the move: the mover's pieces the other side could win, and the other side's pieces the mover could win
  const moverDangerBefore = inDanger(fenBefore, mover);
  const otherDangerBefore = threatsIn(chess);
  const gain = legal.captured ? captureGain(chess, legal) : 0;

  const m = chess.move({ from: legal.from, to: legal.to, ...(legal.promotion ? { promotion: legal.promotion } : {}) });
  const fenAfter = chess.fen();
  // after: the other side is to move
  const moverDangerAfter = threatsIn(chess);
  const otherDangerAfter = inDanger(fenAfter, other);

  const purposes: Purpose[] = [];
  const details: PurposeDetail[] = [];
  const add = (purpose: Purpose, extra: Omit<PurposeDetail, 'purpose' | 'piece'> = {}): void => {
    purposes.push(purpose);
    details.push({ purpose, piece: m.piece, ...extra });
  };
  const path = { from: m.from, to: m.to };

  // 1. gift: the open piece the other side can now take
  if (opts.gift) {
    const open = moverDangerAfter[0];
    add('gift', open ? { from: open.from, to: open.to, victimSquare: open.victimSquare, victimPiece: open.victimPiece } : path);
  }

  // 2. check
  const gaveCheck = chess.inCheck();
  if (gaveCheck) {
    const king = kingSquare(chess, other);
    const checkers = king ? chess.attackers(king, mover) : [];
    const checker = checkers.includes(m.to) ? m.to : checkers[0];
    if (king && checker) add('gave-check', { from: checker, to: king, victimSquare: king, victimPiece: 'k' });
    else add('gave-check', path);
  }

  // 3. captures
  if (m.captured) {
    const capture = { ...path, victimSquare: capturedSquare(m), victimPiece: m.captured };
    if (capturesOnto(chess, m.to).length === 0) add('took-free-piece', capture);
    else if (gain === 0) add('traded', capture);
    else add('took-piece', capture);
  }

  // 4. the moved piece was in danger and is not now
  if (hasVictim(moverDangerBefore, m.from) && !hasVictim(moverDangerAfter, m.to)) add('moved-out-of-danger', path);

  // 5. a piece of the other side is in danger now and was not before
  const newThreats = otherDangerAfter.filter((t) => !hasVictim(otherDangerBefore, t.victimSquare));
  const attack = newThreats.find((t) => t.kind === 'free') ?? newThreats[0];
  if (attack) {
    add(attack.kind === 'free' ? 'attacks-free-piece' : 'attacks-piece', {
      from: attack.from,
      to: attack.victimSquare,
      victimSquare: attack.victimSquare,
      victimPiece: attack.victimPiece,
    });
  }

  // 6. another of the mover's pieces was in danger and is not now
  const saved = moverDangerBefore.find(
    (t) =>
      t.victimSquare !== m.from &&
      chess.get(t.victimSquare)?.color === mover &&
      chess.get(t.victimSquare)?.type === t.victimPiece &&
      !hasVictim(moverDangerAfter, t.victimSquare),
  );
  if (saved) {
    add('guards-piece', { from: m.to, to: saved.victimSquare, guardSquare: saved.victimSquare, guardPiece: saved.victimPiece });
  }

  // 7. castled, promoted
  const castled = m.isKingsideCastle() || m.isQueensideCastle();
  if (castled) add('castled', path);
  if (m.promotion) add('promoted', path);

  // 8. a line piece behind the moved piece now reaches something new
  const opened = uncoveredLines(chess, mover, m.from).find((u) => u.from !== m.to);
  if (opened) {
    add('opened-line', {
      from: opened.from,
      to: opened.target,
      victimSquare: opened.target,
      victimPiece: opened.targetPiece,
      behindSquare: opened.from,
      behindPiece: opened.piece,
    });
  }

  // 9. early development and the centre
  if (fullMoveNumber(fenBefore) <= EARLY_MOVES) {
    const minor = m.piece === 'n' || m.piece === 'b';
    if (minor && rankIndex(m.from) === backRank(mover) && rankIndex(m.to) !== backRank(mover)) add('developed', path);
    else if (m.piece === 'p' && CENTRE.has(m.to)) add('took-centre', path);
  }

  // 10. otherwise
  if (purposes.length === 0) add('improved-piece', path);

  const facts: MoveFacts = {
    san: m.san,
    uci: uciOf(m),
    from: m.from,
    to: m.to,
    color: mover,
    piece: m.piece,
    gaveCheck,
    castled,
    enPassant: m.isEnPassant(),
    purposes,
    details,
    gift: !!opts.gift,
  };
  if (m.captured) facts.captured = m.captured;
  if (m.promotion) facts.promotion = m.promotion;
  return facts;
}
