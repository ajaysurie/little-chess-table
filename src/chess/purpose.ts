// Why a move was played: real chess purposes ordered by tactical/strategic priority.
// Every purpose that is true is kept, and the first is the primary explanation.
// Each purpose comes with the squares the coach needs to draw it.
import type { Chess, Move } from 'chess.js';
import type { Color, MoveFacts, Purpose, PurposeDetail, Square, Threat } from './types';
import { PIECE_VALUE } from './types';
import { captureGain, capturesOnto, inDanger, threatsIn } from './exchange';
import { capturedSquare, playedMotifs, uncoveredLines } from './motifs';
import { openingAfterMove } from './openings';
import { fileIndex, flipTurn, kingSquare, opposite, parseUci, rankIndex, squareAt, tryLoad, uciOf } from './rules';

const CENTRE: ReadonlySet<Square> = new Set(['d4', 'e4', 'd5', 'e5']);
const CENTRE_LIST: readonly Square[] = ['d4', 'e4', 'd5', 'e5'];

/** Early development and centre moves (first 12 full moves). */
const EARLY_MOVES = 12;
/** Early queen sortie window (first 10 full moves). */
const EARLY_QUEEN_MOVES = 10;

export interface MoveFactsOptions {
  /** the opponent left a piece open on purpose */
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

/** Null-move check: if `mover` got to move again in `fenAfter`, would they have mate in 1? */
function nullMoveMateThreat(fenAfter: string): Move | null {
  const flipped = flipTurn(fenAfter);
  if (!flipped) return null;
  const probe = tryLoad(flipped);
  if (!probe) return null;
  for (const m of probe.moves({ verbose: true })) {
    if (m.san.endsWith('#')) return m;
  }
  return null;
}

/** True when `side` has two rooks on its back rank with only empty squares between them. */
function rooksConnected(chess: Chess, side: Color): boolean {
  const rank = backRank(side);
  const files: number[] = [];
  for (let f = 0; f < 8; f++) {
    const sq = squareAt(f, rank);
    if (!sq) continue;
    const p = chess.get(sq);
    if (p?.color === side && p.type === 'r') files.push(f);
  }
  if (files.length < 2) return false;
  for (let f = files[0] + 1; f < files[files.length - 1]; f++) {
    const sq = squareAt(f, rank);
    if (sq && chess.get(sq)) return false;
  }
  return true;
}

/** True when `file` has no friendly pawns (open or half-open file for a rook). */
function isOpenOrHalfOpenFile(chess: Chess, side: Color, file: number): boolean {
  for (let r = 0; r < 8; r++) {
    const sq = squareAt(file, r);
    const p = sq ? chess.get(sq) : null;
    if (p?.color === side && p.type === 'p') return false;
  }
  return true;
}

/** True when `m` cleared a square between the mover's uncastled king and one of its rooks. */
function clearedCastlingLane(fenBefore: string, chessBefore: Chess, chessAfter: Chess, m: Move, mover: Color): boolean {
  if (m.piece === 'k' || m.piece === 'r' || m.piece === 'p') return false;
  const castlingField = fenBefore.split(' ')[2] ?? '-';
  const kingSide = mover === 'w' ? castlingField.includes('K') : castlingField.includes('k');
  const queenSide = mover === 'w' ? castlingField.includes('Q') : castlingField.includes('q');
  if (!kingSide && !queenSide) return false;
  const r = backRank(mover);
  const f = fileIndex(m.from);
  if (rankIndex(m.from) !== r) return false;
  const kSq = kingSquare(chessBefore, mover);
  if (!kSq || rankIndex(kSq) !== r) return false;
  const ksSquares = [5, 6];
  const qsSquares = [1, 2, 3];
  const clearedKs =
    kingSide &&
    ksSquares.includes(f) &&
    ksSquares.every((col) => {
      const sq = squareAt(col, r);
      return sq ? !chessAfter.get(sq) : false;
    });
  const clearedQs =
    queenSide &&
    qsSquares.includes(f) &&
    qsSquares.every((col) => {
      const sq = squareAt(col, r);
      return sq ? !chessAfter.get(sq) : false;
    });
  return clearedKs || clearedQs;
}

/** Count how many central squares (`d4, e4, d5, e5`) `side` attacks with the piece on `sq`. */
function centreControlOfSquare(chess: Chess, side: Color, sq: Square): number {
  let count = 0;
  for (const cSq of CENTRE_LIST) {
    if (chess.attackers(cSq, side).includes(sq)) count++;
  }
  return count;
}

/**
 * Facts about one move: what it did and why it was played (purposes in priority order, with one detail per
 * purpose). The mover is the side to move in `fenBefore`; "the other side" is the one that answers.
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

  const beforeClone = tryLoad(fenBefore);
  const rooksConnectedBefore = beforeClone ? rooksConnected(beforeClone, mover) : false;
  const centreBefore = beforeClone ? centreControlOfSquare(beforeClone, mover, legal.from) : 0;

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
    if (purposes.includes(purpose)) return;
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

  // 3. captures (before geometric line motifs so a capture/trade is explained clearly first)
  if (m.captured) {
    const capture = { ...path, victimSquare: capturedSquare(m), victimPiece: m.captured };
    if (capturesOnto(chess, m.to).length === 0) add('took-free-piece', capture);
    else if (gain === 0) add('traded', capture);
    else add('took-piece', capture);
  }

  // 4. tactical motifs played by this move (fork, real piece pin, skewer, discovered attack)
  const motifs = playedMotifs(fenBefore, uciOf(m));
  for (const motif of motifs) {
    if (motif.kind === 'fork' && motif.targets && motif.targets.length >= 2) {
      add('fork', { from: m.to, to: motif.targets[0], victimSquare: motif.targets[0], targets: motif.targets });
    } else if ((motif.kind === 'pin' || motif.kind === 'pinToPiece') && motif.pinned && motif.behind) {
      const pinnedPiece = chess.get(motif.pinned)?.type;
      const behindPiece = chess.get(motif.behind)?.type;
      // Only call it a pin when pinning a real piece (knight/bishop/rook/queen), not a starting pawn like f7.
      if (pinnedPiece && PIECE_VALUE[pinnedPiece] >= 3) {
        add('pin', {
          from: m.to,
          to: motif.pinned,
          pinnedSquare: motif.pinned,
          victimSquare: motif.pinned,
          victimPiece: pinnedPiece,
          behindSquare: motif.behind,
          behindPiece,
        });
      }
    } else if (motif.kind === 'skewer' && motif.pinned && motif.behind) {
      const frontPiece = chess.get(motif.pinned)?.type;
      const behindPiece = chess.get(motif.behind)?.type;
      if (frontPiece && PIECE_VALUE[frontPiece] >= 3) {
        add('skewer', {
          from: m.to,
          to: motif.pinned,
          pinnedSquare: motif.pinned,
          victimSquare: motif.pinned,
          victimPiece: frontPiece,
          behindSquare: motif.behind,
          behindPiece,
        });
      }
    } else if ((motif.kind === 'discoveredCheck' || motif.kind === 'discoveredAttack') && motif.behind) {
      const behindPiece = chess.get(motif.behind)?.type;
      const target = motif.targets?.[0];
      const targetPiece = target ? chess.get(target)?.type : undefined;
      add('discovered-attack', {
        from: motif.behind,
        to: target ?? m.to,
        behindSquare: motif.behind,
        behindPiece,
        victimSquare: target,
        victimPiece: targetPiece,
      });
    }
  }

  // 5. threatens checkmate in one (null-move probe)
  if (!gaveCheck && !chess.isGameOver()) {
    const mateThreat = nullMoveMateThreat(fenAfter);
    if (mateThreat) {
      const otherKing = kingSquare(chess, other);
      add('threatens-mate', {
        from: mateThreat.from,
        to: mateThreat.to,
        victimSquare: otherKing ?? mateThreat.to,
        victimPiece: 'k',
        threatSan: mateThreat.san,
      });
    }
  }

  // 6. the moved piece was in danger and is not now
  if (hasVictim(moverDangerBefore, m.from) && !hasVictim(moverDangerAfter, m.to)) add('moved-out-of-danger', path);

  // 7. a piece of the other side is in danger now and was not before
  const newThreats = otherDangerAfter.filter((t) => !hasVictim(otherDangerBefore, t.victimSquare));
  const distinctVictims = [...new Set(newThreats.map((t) => t.victimSquare))];
  if (distinctVictims.length >= 2 && !purposes.includes('fork')) {
    const primary = newThreats[0];
    add('fork', {
      from: primary.from,
      to: primary.victimSquare,
      victimSquare: primary.victimSquare,
      victimPiece: primary.victimPiece,
      targets: distinctVictims.slice(0, 2),
    });
  }
  const attack = newThreats.find((t) => t.kind === 'free') ?? newThreats[0];
  if (attack) {
    add(attack.kind === 'free' ? 'attacks-free-piece' : 'attacks-piece', {
      from: attack.from,
      to: attack.victimSquare,
      victimSquare: attack.victimSquare,
      victimPiece: attack.victimPiece,
    });
  }

  // 8. pawn chasing a minor/major piece (even if guarded)
  if (m.piece === 'p') {
    const probe = flipTurn(fenAfter);
    const probeChess = probe ? tryLoad(probe) : null;
    if (probeChess) {
      const chased = probeChess
        .moves({ verbose: true, square: m.to })
        .filter((mv) => mv.captured && PIECE_VALUE[mv.captured] >= 3)
        .sort((a, b) => PIECE_VALUE[b.captured!] - PIECE_VALUE[a.captured!])[0];
      if (chased?.captured) {
        add('pawn-chases-piece', {
          from: m.to,
          to: chased.to,
          victimSquare: chased.to,
          victimPiece: chased.captured,
        });
      }
    }
  }

  // 9. another of the mover's pieces was in danger and is not now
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

  // 10. castled, promoted
  const castled = m.isKingsideCastle() || m.isQueensideCastle();
  if (castled) add('castled', path);
  if (m.promotion) add('promoted', path);

  // 11. early queen sortie (first 10 moves)
  const moveNo = fullMoveNumber(fenBefore);
  if (m.piece === 'q' && moveNo <= EARLY_QUEEN_MOVES) {
    add('early-queen', path);
  }

  // 12. a line piece behind the moved piece now reaches something new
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

  // 13. early development and centre control
  if (moveNo <= EARLY_MOVES) {
    const minor = m.piece === 'n' || m.piece === 'b';
    if (minor && rankIndex(m.from) === backRank(mover) && rankIndex(m.to) !== backRank(mover)) add('developed', path);
    else if (m.piece === 'p' && CENTRE.has(m.to)) add('took-centre', path);
  }

  // 14. prepares castling (cleared the last piece between king and rook)
  if (beforeClone && clearedCastlingLane(fenBefore, beforeClone, chess, m, mover)) {
    add('prepares-castling', path);
  }

  // 15. connects the rooks on the back rank
  if (!rooksConnectedBefore && rooksConnected(chess, mover)) {
    add('connects-rooks', path);
  }

  // 16. rook moves onto an open or half-open file
  if (m.piece === 'r' && fileIndex(m.from) !== fileIndex(m.to) && isOpenOrHalfOpenFile(chess, mover, fileIndex(m.to))) {
    add('rook-to-open-file', path);
  }

  // 17. controls more central squares
  const centreAfter = centreControlOfSquare(chess, mover, m.to);
  if (centreAfter > centreBefore && m.piece !== 'k') {
    add('controls-centre', path);
  }

  // 18. quiet fallback when nothing else applies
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
  const namedOpening = openingAfterMove(fenBefore, uciOf(m));
  if (namedOpening) facts.opening = namedOpening;
  if (m.captured) facts.captured = m.captured;
  if (m.promotion) facts.promotion = m.promotion;
  return facts;
}
