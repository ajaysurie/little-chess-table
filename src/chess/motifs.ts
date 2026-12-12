// Tactic detectors (DESIGN.md 6.6). Geometry finds a candidate and the engine confirms it, so a tactic
// that loses is never named. Castling, en passant and promotion come from the chess.js move flags and
// need no confirmation.
import type { Chess, Move } from 'chess.js';
import type { Color, EngineLine, Motif, MotifKind, MotifMove, PieceSymbol, Square } from './types';
import { PIECE_VALUE } from './types';
import { captureGain, capturesOnto } from './exchange';
import { fileIndex, flipTurn, kingSquare, opposite, playUci, rankIndex, squareAt, tryLoad, uciOf } from './rules';

/** A tactic (or an endgame idea's move) still counts when it is this close to the best line. */
export const CONFIRM_MARGIN_CP = 80;

/** Scores the engine confirms against, both from the mover's point of view, in centipawns. */
export interface PlayedScores {
  /** best score in the position before the move */
  bestBefore: number;
  /** score after the move */
  after: number;
}

// ------------------------------------------------------------------------------------------ geometry

type Step = readonly [number, number];

const DIAGONAL: readonly Step[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const STRAIGHT: readonly Step[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const BOTH: readonly Step[] = [...DIAGONAL, ...STRAIGHT];

function isLinePiece(p: PieceSymbol): boolean {
  return p === 'b' || p === 'r' || p === 'q';
}

function stepsFor(p: PieceSymbol): readonly Step[] {
  if (p === 'b') return DIAGONAL;
  if (p === 'r') return STRAIGHT;
  if (p === 'q') return BOTH;
  return [];
}

/** A piece of this type moves along a line in this direction. */
function slidesAlong(p: PieceSymbol, step: Step): boolean {
  const diagonal = step[0] !== 0 && step[1] !== 0;
  return p === 'q' || (p === 'b' && diagonal) || (p === 'r' && !diagonal);
}

/** The unit step from `a` toward `b` when they share a rank, file or diagonal, else null. */
function lineStep(a: Square, b: Square): Step | null {
  const df = fileIndex(b) - fileIndex(a);
  const dr = rankIndex(b) - rankIndex(a);
  if (df === 0 && dr === 0) return null;
  if (df !== 0 && dr !== 0 && Math.abs(df) !== Math.abs(dr)) return null;
  return [Math.sign(df), Math.sign(dr)];
}

/** Squares strictly between `a` and `b`. Empty when they do not share a line. */
export function between(a: Square, b: Square): Square[] {
  const step = lineStep(a, b);
  if (!step) return [];
  const out: Square[] = [];
  let f = fileIndex(a) + step[0];
  let r = rankIndex(a) + step[1];
  let sq = squareAt(f, r);
  while (sq && sq !== b) {
    out.push(sq);
    f += step[0];
    r += step[1];
    sq = squareAt(f, r);
  }
  return out;
}

/** Occupied squares met walking from `from` (not included) along `step`, nearest first, at most `limit`. */
function piecesAlong(chess: Chess, from: Square, step: Step, limit: number): Square[] {
  const out: Square[] = [];
  let f = fileIndex(from);
  let r = rankIndex(from);
  for (;;) {
    f += step[0];
    r += step[1];
    const sq = squareAt(f, r);
    if (!sq) break;
    if (chess.get(sq)) {
      out.push(sq);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export interface UncoveredLine {
  /** the line piece that can now see further */
  from: Square;
  piece: PieceSymbol;
  /** the enemy piece it now reaches through the vacated square */
  target: Square;
  targetPiece: PieceSymbol;
}

/**
 * Line pieces of `side` whose line ran through `vacated` (now empty) and now reaches an enemy piece
 * beyond it. Used for "opened a line" and for discovered attacks.
 */
export function uncoveredLines(chess: Chess, side: Color, vacated: Square): UncoveredLine[] {
  if (chess.get(vacated)) return [];
  const out: UncoveredLine[] = [];
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== side || !isLinePiece(p.type)) continue;
      const step = lineStep(p.square, vacated);
      if (!step || !slidesAlong(p.type, step)) continue;
      if (between(p.square, vacated).some((s) => chess.get(s))) continue;
      const [target] = piecesAlong(chess, vacated, step, 1);
      const t = target ? chess.get(target) : undefined;
      if (!target || !t || t.color === side) continue;
      out.push({ from: p.square, piece: p.type, target, targetPiece: t.type });
    }
  }
  return out;
}

// -------------------------------------------------------------------------------- line relations

type LineKind = 'pin' | 'pinToPiece' | 'skewer';

interface LineRelation {
  kind: LineKind;
  /** the line piece */
  attacker: Square;
  /** the enemy piece it attacks */
  front: Square;
  /** the enemy piece behind it on the same line */
  behind: Square;
}

function relationKind(front: PieceSymbol, behind: PieceSymbol): LineKind | null {
  if (front !== 'k' && behind === 'k') return 'pin';
  if ((front === 'k' || front === 'q') && PIECE_VALUE[behind] < PIECE_VALUE[front]) return 'skewer';
  if (front !== 'k' && PIECE_VALUE[behind] > PIECE_VALUE[front]) return 'pinToPiece';
  return null;
}

/** Pins and skewers by `side`'s line pieces, from geometry alone. */
function lineRelations(chess: Chess, side: Color): LineRelation[] {
  const out: LineRelation[] = [];
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== side || !isLinePiece(p.type)) continue;
      for (const step of stepsFor(p.type)) {
        const [front, behind] = piecesAlong(chess, p.square, step, 2);
        if (!front || !behind) continue;
        const f = chess.get(front);
        const b = chess.get(behind);
        if (!f || !b || f.color === side || b.color === side) continue;
        const kind = relationKind(f.type, b.type);
        if (kind) out.push({ kind, attacker: p.square, front, behind });
      }
    }
  }
  return out;
}

function relationKey(r: LineRelation): string {
  return `${r.kind}:${r.front}:${r.behind}`;
}

/** The pinned piece (whose side is to move) has no legal move off the line to its king. */
function pinHolds(chess: Chess, r: LineRelation): boolean {
  const line = new Set<Square>([r.attacker, ...between(r.attacker, r.behind)]);
  return chess.moves({ square: r.front, verbose: true }).every((m) => line.has(m.to));
}

// ------------------------------------------------------------------------------------ detectors

interface Candidate {
  kind: MotifKind;
  square: Square;
  targets?: Square[];
  pinned?: Square;
  behind?: Square;
  checkers?: Square[];
}

const FLAG_KINDS: ReadonlySet<MotifKind> = new Set<MotifKind>(['castling', 'enPassant', 'promotion']);

/** Castling, en passant and promotion: rule facts that need no engine confirmation. */
export function isFlagMotif(kind: MotifKind): boolean {
  return FLAG_KINDS.has(kind);
}

function isCastle(m: Move): boolean {
  return m.isKingsideCastle() || m.isQueensideCastle();
}

/** Squares holding pieces that moved: the destination, plus the rook when castling. */
function movedSquares(m: Move): Square[] {
  if (!isCastle(m)) return [m.to];
  const rank = m.to[1];
  return [m.to, `${m.isKingsideCastle() ? 'f' : 'd'}${rank}` as Square];
}

/** For en passant, the square of the pawn that was taken. */
export function capturedSquare(m: Move): Square {
  return m.isEnPassant() ? (`${m.to[0]}${m.from[1]}` as Square) : m.to;
}

/** The best gain the side to move gets by an ordinary capture on `square`; 0 when no capture wins anything. */
function bestCaptureGain(pos: Chess, square: Square): number {
  let best = 0;
  for (const m of capturesOnto(pos, square)) best = Math.max(best, captureGain(pos, m));
  return best;
}

/** What the mover would win by taking the piece on a square now; null when the turn cannot be swapped. */
type GainFor = (square: Square) => number | null;

/**
 * Gains for the mover in the position after its move, with the turn swapped back to it. The swapped
 * position is built once, on first use. Null while the other side is in check (6.4).
 */
function moverGains(chess: Chess, mover: Color): GainFor {
  let pos: Chess | null | undefined;
  return (square) => {
    if (pos === undefined) {
      const fen = chess.turn() === mover ? chess.fen() : flipTurn(chess.fen());
      pos = fen ? tryLoad(fen) : null;
    }
    return pos ? bestCaptureGain(pos, square) : null;
  };
}

/** The side to move can win the piece on `square` (gain 1 or more), en passant included. */
function inDangerNow(chess: Chess, square: Square, justDoublePushed: boolean): boolean {
  if (bestCaptureGain(chess, square) >= 1) return true;
  return justDoublePushed && chess.moves({ verbose: true }).some((x) => x.isEnPassant() && captureGain(chess, x) >= 1);
}

function detectFork(chess: Chess, m: Move, mover: Color, gainFor: GainFor): Candidate | null {
  if (isCastle(m)) return null;
  const value = PIECE_VALUE[m.promotion ?? m.piece];
  const reached: Square[] = [];
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color === mover) continue;
      if (chess.attackers(p.square, mover).includes(m.to)) reached.push(p.square);
    }
  }
  if (reached.length < 2) return null;
  const targets = reached.filter((sq) => {
    const t = chess.get(sq);
    if (!t) return false;
    if (t.type === 'k' || PIECE_VALUE[t.type] > value) return true;
    // free: it can be won for its full value; with the owner in check, undefended counts as free
    const gain = gainFor(sq);
    return gain === null ? chess.attackers(sq, t.color).length === 0 : gain >= PIECE_VALUE[t.type];
  });
  if (targets.length < 2) return null;
  // the forking piece itself must not be in danger (the other side is to move here)
  if (inDangerNow(chess, m.to, m.isBigPawn())) return null;
  return { kind: 'fork', square: m.to, targets };
}

function detectChecks(chess: Chess, m: Move, mover: Color): Candidate[] {
  if (!chess.inCheck()) return [];
  const king = kingSquare(chess, opposite(mover));
  if (!king) return [];
  const moved = movedSquares(m);
  const checkers = chess.attackers(king, mover).sort((a, b) => Number(b === m.to) - Number(a === m.to));
  if (checkers.length >= 2) return [{ kind: 'doubleCheck', square: m.to, targets: [king], checkers }];
  if (checkers.length === 1 && !moved.includes(checkers[0])) {
    return [{ kind: 'discoveredCheck', square: checkers[0], targets: [king], checkers }];
  }
  return [];
}

function detectLines(chess: Chess, mover: Color, existing: ReadonlySet<string>): Candidate[] {
  const out: Candidate[] = [];
  for (const r of lineRelations(chess, mover)) {
    if (existing.has(relationKey(r))) continue;
    if (r.kind === 'pin' && !pinHolds(chess, r)) continue;
    const c: Candidate = { kind: r.kind, square: r.attacker, targets: [r.front, r.behind], behind: r.behind };
    if (r.kind !== 'skewer') c.pinned = r.front;
    out.push(c);
  }
  return out;
}

function detectDiscoveredAttacks(chess: Chess, m: Move, mover: Color, gainFor: GainFor): Candidate[] {
  if (isCastle(m)) return [];
  const lines = uncoveredLines(chess, mover, m.from).filter((u) => u.from !== m.to && u.targetPiece !== 'k');
  const enemy = opposite(mover);
  const out: Candidate[] = [];
  for (const u of lines) {
    // now in danger; with the other side in check, a target worth more than the line piece or undefended counts
    const gain = gainFor(u.target);
    const inDanger =
      gain === null
        ? PIECE_VALUE[u.targetPiece] > PIECE_VALUE[u.piece] || chess.attackers(u.target, enemy).length === 0
        : gain >= 1;
    if (inDanger) out.push({ kind: 'discoveredAttack', square: u.from, targets: [u.target] });
  }
  return out;
}

/** Tactic candidates for one move. `chess` is the position after it; `existing` holds line keys from before it. */
function detectTactics(chess: Chess, m: Move, mover: Color, existing: ReadonlySet<string>): Candidate[] {
  const out: Candidate[] = [];
  const gainFor = moverGains(chess, mover);
  const fork = detectFork(chess, m, mover, gainFor);
  if (fork) out.push(fork);
  out.push(...detectLines(chess, mover, existing));
  out.push(...detectChecks(chess, m, mover));
  out.push(...detectDiscoveredAttacks(chess, m, mover, gainFor));
  return out;
}

/** Castling, en passant and promotion, read from the move's flags. */
function flagCandidates(m: Move): Candidate[] {
  const out: Candidate[] = [];
  if (isCastle(m)) out.push({ kind: 'castling', square: m.to });
  if (m.isEnPassant()) out.push({ kind: 'enPassant', square: m.to, targets: [capturedSquare(m)] });
  if (m.isPromotion()) out.push({ kind: 'promotion', square: m.to });
  return out;
}

function motifMove(m: Move): MotifMove {
  const mm: MotifMove = { from: m.from, to: m.to, san: m.san, uci: uciOf(m) };
  if (m.promotion) mm.promotion = m.promotion;
  return mm;
}

function toMotif(c: Candidate, status: Motif['status'], by: Color, m: Move, tacticConfirmed: boolean): Motif {
  const motif: Motif = {
    kind: c.kind,
    status,
    by,
    move: motifMove(m),
    square: c.square,
    confirmed: isFlagMotif(c.kind) || tacticConfirmed,
  };
  if (c.targets) motif.targets = c.targets;
  if (c.pinned) motif.pinned = c.pinned;
  if (c.behind) motif.behind = c.behind;
  if (c.checkers) motif.checkers = c.checkers;
  return motif;
}

function existingKeys(chess: Chess, side: Color): Set<string> {
  return new Set(lineRelations(chess, side).map(relationKey));
}

// -------------------------------------------------------------------------------- entry points

/**
 * The move is among the first 3 engine lines and within 80 cp of the best (lines best first, scored
 * from the side to move). Used to confirm available tactics and endgame ideas.
 */
export function inTopLines(uci: string, lines: readonly EngineLine[] | undefined): boolean {
  if (!lines || lines.length === 0) return false;
  const best = lines[0].scoreCp;
  return lines.slice(0, 3).some((l) => l.uci === uci && best - l.scoreCp <= CONFIRM_MARGIN_CP);
}

export interface AvailableOptions {
  /**
   * Return only confirmed motifs, and skip the tactic geometry for moves outside the engine's top 3.
   * Much faster; what the facts and the secrets need.
   */
  confirmedOnly?: boolean;
}

/**
 * Motifs the side to move could play now, one entry per legal move and kind. A tactic is confirmed
 * only when its move is in the engine's top 3 within 80 cp; without lines, tactics stay unconfirmed.
 * Castling, en passant and promotion are always confirmed.
 */
export function availableMotifs(fen: string, engineLines?: readonly EngineLine[], opts: AvailableOptions = {}): Motif[] {
  const chess = tryLoad(fen);
  if (!chess) return [];
  const mover = chess.turn();
  const existing = existingKeys(chess, mover);
  const out: Motif[] = [];
  for (const legal of chess.moves({ verbose: true })) {
    const confirmed = inTopLines(uciOf(legal), engineLines);
    const found = flagCandidates(legal);
    if (confirmed || !opts.confirmedOnly) {
      const m = chess.move({ from: legal.from, to: legal.to, ...(legal.promotion ? { promotion: legal.promotion } : {}) });
      found.unshift(...detectTactics(chess, m, mover, existing));
      chess.undo();
    }
    for (const c of found) {
      const motif = toMotif(c, 'available', mover, legal, confirmed);
      if (motif.confirmed || !opts.confirmedOnly) out.push(motif);
    }
  }
  return out;
}

/**
 * Motifs the move just played. With scores, a tactic is confirmed when the score after the move is no
 * more than 80 cp below the best score before it; without scores, tactics stay unconfirmed.
 * Castling, en passant and promotion are always confirmed. Returns [] for an illegal move.
 */
export function playedMotifs(fenBefore: string, uci: string, scores?: PlayedScores): Motif[] {
  const chess = tryLoad(fenBefore);
  if (!chess) return [];
  const mover = chess.turn();
  const existing = existingKeys(chess, mover);
  const m = playUci(chess, uci);
  if (!m) return [];
  const confirmed = !!scores && scores.after >= scores.bestBefore - CONFIRM_MARGIN_CP;
  const found = [...detectTactics(chess, m, mover, existing), ...flagCandidates(m)];
  return found.map((c) => toMotif(c, 'played', mover, m, confirmed));
}
