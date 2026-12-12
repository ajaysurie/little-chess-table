// The hint ladder (DESIGN.md 7.6). In Kid Mode a hint comes in three steps: a question, where to
// look, then the move with one reason; pressing again repeats the move. Grown-Up Mode gets the move
// in one press. The subject is chosen once per position, and a new position starts a new ladder.
import type { Chess, Move } from '../chess/rules';
import { fenKey, opposite, tryLoad } from '../chess/rules';
import { capturesOnto, guards as guardsOf, threatsIn } from '../chess/exchange';
import type { PositionFacts, Square, Threat } from '../chess/types';
import { PIECE_NAME } from '../chess/types';
import { NO_LINE, formatScore, opponentLineId, tacticPhrase } from './lines';
import {
  byGain,
  confirmedTactic,
  engineLines,
  finishPlan,
  formatMoves,
  legalByUci,
  noLinePlan,
  positionFor,
  ruleBestMove,
} from './plans';
import type { CoachPlan, LineId, Mark, Mode } from './types';

export type HintSubject = 'mate' | 'check' | 'take' | 'save' | 'best' | 'tactic' | 'none';
/** How the move saves the piece: hint.save.3.move, .guard or .capture */
export type SaveKind = 'move' | 'guard' | 'capture';
/** What kind of move the best hint is: hint.best.3.castle, .develop, .centre, .capture, .check or .other */
export type BestKind = 'castle' | 'develop' | 'centre' | 'capture' | 'check' | 'other';
/** The tactics a face-down medallion can start a ladder for (DESIGN.md 8.3). */
export type TacticSecret = 'fork' | 'pin' | 'discoveredCheck';

export interface HintState {
  /** fenKey of the position this ladder belongs to */
  key: string;
  subject: HintSubject;
  /** the move step 3 shows; '' when there is none */
  uci: string;
  /** the piece that matters: the target (take), the piece in danger (save), else the piece to move */
  focus?: Square;
  kind?: SaveKind | BestKind;
  /** save by guarding: the square of the piece that protects it once the move is made */
  guard?: Square;
  secret?: TacticSecret;
  /** the last step shown; 0 before the first press */
  step: 0 | 1 | 2 | 3;
}

export interface HintContext {
  /** the opponent's name for `{opp}` */
  oppName: string;
  /** opponent level; at 5 the opponent is Ollie and says "I" */
  level: number;
  /** set when a face-down medallion was tapped: the ladder is about that tactic */
  secret?: TacticSecret;
  /** SAN of a player move in facts.fen; chess.js gives it when absent */
  sanOf?: (uci: string) => string;
}

const uciOf = (m: Move): string => `${m.from}${m.to}${m.promotion ?? ''}`;
const isCastle = (m: Move): boolean => m.isKingsideCastle() || m.isQueensideCastle();
const isDevelop = (m: Move): boolean => {
  const first = m.color === 'w' ? '1' : '8';
  return (m.piece === 'n' || m.piece === 'b') && m.from[1] === first && m.to[1] !== first;
};
const isCentrePawn = (m: Move): boolean => m.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(m.to);

function bestKind(m: Move): BestKind {
  if (isCastle(m)) return 'castle';
  if (isDevelop(m)) return 'develop';
  if (isCentrePawn(m)) return 'centre';
  if (m.isCapture()) return 'capture';
  if (/[+#]$/.test(m.san)) return 'check';
  return 'other';
}

function engineMove(facts: PositionFacts, c: Chess): Move | null {
  return facts.best ? legalByUci(c, facts.best.uci) : null;
}

/** With engine facts, the move must be one of the scored lines within `margin` of the best. */
function withinBest(facts: PositionFacts, uci: string, margin: number): boolean {
  if (!facts.best) return true;
  const line = engineLines(facts).find((l) => l.uci === uci);
  return line !== undefined && facts.best.scoreCp - line.scoreCp <= margin;
}

/**
 * The plain move: among the top 3 lines within 60 cp of the best, castling, then a knight or
 * bishop off its first rank, then a pawn to the centre; if none of those is there, the best move.
 */
function plainMove(facts: PositionFacts, c: Chess): Move | null {
  const best = facts.best;
  if (!best) return null;
  const moves = engineLines(facts)
    .slice(0, 3)
    .filter((l) => best.scoreCp - l.scoreCp <= 60)
    .map((l) => legalByUci(c, l.uci))
    .filter((m): m is Move => m !== null);
  return moves.find(isCastle) ?? moves.find(isDevelop) ?? moves.find(isCentrePawn) ?? moves[0] ?? null;
}

/** After the move, the piece that was in danger can no longer be won (gain 2 or more). */
function fixes(c: Chess, m: Move, danger: Threat): boolean {
  const pieceNow = m.from === danger.victimSquare ? m.to : danger.victimSquare;
  c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  const fixed = c.isCheckmate() || !threatsIn(c).some((t) => t.victimSquare === pieceNow && t.gain >= 2);
  c.undo();
  return fixed;
}

/**
 * How the move saves the piece. For a guard, also which piece protects it once the move is made:
 * the moving piece, or one whose line the move opens (d4 can let the c1 bishop protect g5).
 */
function saveDetail(c: Chess, facts: PositionFacts, m: Move, danger: Threat): { kind: SaveKind; guard?: Square } {
  if (m.from === danger.victimSquare) return { kind: 'move' };
  if (m.isCapture()) {
    const opp = positionFor(facts.fen, opposite(facts.player));
    const attackers = new Set<Square>(facts.myDanger.filter((t) => t.victimSquare === danger.victimSquare).map((t) => t.from));
    if (opp) for (const x of capturesOnto(opp, danger.victimSquare)) attackers.add(x.from);
    if (attackers.has(m.to)) return { kind: 'capture' };
  }
  const before = guardsOf(facts.fen, danger.victimSquare);
  c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  const after = guardsOf(c.fen(), danger.victimSquare);
  c.undo();
  return { kind: 'guard', guard: after.find((s) => s === m.to) ?? after.find((s) => !before.includes(s)) ?? m.to };
}

/** Chooses the subject and its move, first match (DESIGN.md 7.6). */
function chooseHint(facts: PositionFacts, mode: Mode, ctx: HintContext, key: string): HintState {
  const none: HintState = { key, subject: 'none', uci: '', step: 0 };
  const c = tryLoad(facts.fen);
  if (!c || c.turn() !== facts.player) return none;
  const moves = c.moves({ verbose: true });
  if (moves.length === 0) return none;

  if (ctx.secret) {
    const motif = facts.motifs.find(
      (x) => x.kind === ctx.secret && x.status === 'available' && x.confirmed && x.by === facts.player,
    );
    const m = motif ? legalByUci(c, motif.move.uci) : null;
    if (m) return { key, subject: 'tactic', uci: uciOf(m), focus: m.from, secret: ctx.secret, step: 0 };
  }

  // 1. a mate in one
  const mates = moves.filter((m) => m.san.endsWith('#'));
  if (mates.length > 0) {
    const m = mates.find((x) => uciOf(x) === facts.best?.uci) ?? mates[0];
    return { key, subject: 'mate', uci: uciOf(m), focus: m.from, step: 0 };
  }

  // 2. the player is in check
  if (c.inCheck()) {
    const m = engineMove(facts, c) ?? ruleBestMove(c);
    if (m) return { key, subject: 'check', uci: uciOf(m), focus: m.from, step: 0 };
  }

  // 3. a free enemy piece (gain 2 or more), and taking it is within 80 cp of the best move
  for (const t of byGain(facts.myChances)) {
    if (t.gain < 2) continue;
    const m = moves.find((x) => x.from === t.from && x.to === t.to && (!x.promotion || x.promotion === 'q'));
    if (m && withinBest(facts, uciOf(m), 80)) return { key, subject: 'take', uci: uciOf(m), focus: t.victimSquare, step: 0 };
  }

  // 4. one of the player's pieces is in danger (gain 2 or more), and the best move fixes that
  const danger = byGain(facts.myDanger).find((t) => t.gain >= 2);
  if (danger) {
    const m = engineMove(facts, c) ?? ruleBestMove(c);
    if (m && fixes(c, m, danger)) {
      const { kind, guard } = saveDetail(c, facts, m, danger);
      const state: HintState = { key, subject: 'save', uci: uciOf(m), focus: danger.victimSquare, kind, step: 0 };
      if (guard) state.guard = guard;
      return state;
    }
  }

  // 5. the plain move in Kid Mode, the engine's best move in Grown-Up Mode
  const m = (mode === 'kid' ? plainMove(facts, c) : engineMove(facts, c)) ?? ruleBestMove(c);
  if (!m) return none;
  return { key, subject: 'best', uci: uciOf(m), focus: m.from, kind: bestKind(m), step: 0 };
}

const TACTIC_QUESTION: Record<TacticSecret, LineId> = {
  fork: 'secret.hidden.fork',
  pin: 'secret.hidden.pin',
  discoveredCheck: 'secret.hidden.discovered',
};

const TACTIC_REASON: Record<TacticSecret, LineId> = {
  fork: 'demo.fork',
  pin: 'demo.pin',
  discoveredCheck: 'demo.discoveredCheck',
};

/** For a save by guarding: the guard line it makes and the guard's name ("Protect it with your bishop."). */
function saveGuard(s: HintState, m: Move, c: Chess): { mark: Mark; name: string } | null {
  if (s.kind !== 'guard' || !s.guard || !s.focus) return null;
  const type = s.guard === m.to ? m.piece : (c.get(s.guard)?.type ?? m.piece);
  return { mark: { type: 'guard', from: s.guard, to: s.focus }, name: PIECE_NAME[type] };
}

function kidStep(s: HintState, m: Move, c: Chess, facts: PositionFacts, ctx: HintContext): CoachPlan {
  const piece = PIECE_NAME[m.piece];
  if (s.step === 1) {
    // A question first: what to look for, and no marks.
    let lineId: LineId;
    if (s.subject === 'mate') lineId = 'hint.mate.1';
    else if (s.subject === 'check') lineId = 'hint.check.1';
    else if (s.subject === 'take') lineId = opponentLineId('hint.take.1', ctx.level);
    else if (s.subject === 'save') lineId = 'hint.save.1';
    else if (s.subject === 'tactic' && s.secret) lineId = TACTIC_QUESTION[s.secret];
    else lineId = s.kind === 'castle' || s.kind === 'develop' ? 'hint.best.1.develop' : 'hint.best.1.other';
    return { marks: [], lineId, slots: { opp: ctx.oppName, piece }, ask: true, followUp: 'show-me' };
  }

  if (s.step === 2) {
    // Where to look: a ring on the piece that matters.
    const focus = s.focus ?? m.from;
    if (s.subject === 'take') return { marks: [{ type: 'target', square: focus }], lineId: NO_LINE, slots: {} };
    if (s.subject === 'save') {
      return { marks: [{ type: 'danger', square: focus }], lineId: 'hint.save.2', slots: {}, ask: true, followUp: 'show-me' };
    }
    return { marks: [{ type: 'focus', square: m.from }], lineId: NO_LINE, slots: {} };
  }

  // The move: an idea arrow and one reason.
  const marks: Mark[] = [{ type: 'arrow-idea', from: m.from, to: m.to }];
  switch (s.subject) {
    case 'mate':
      return { marks, lineId: 'hint.mate.3', slots: {} };
    case 'check':
      return { marks, lineId: 'hint.check.3', slots: {} };
    case 'take':
      return { marks, lineId: 'hint.take.3', slots: { piece } };
    case 'save': {
      const guard = saveGuard(s, m, c);
      if (guard) marks.push(guard.mark);
      return { marks, lineId: `hint.save.3.${s.kind ?? 'move'}`, slots: { guard: guard?.name ?? piece } };
    }
    case 'tactic': {
      const secret = s.secret ?? 'fork';
      const motif = facts.motifs.find((x) => x.kind === secret && x.move.uci === s.uci);
      const behind = motif?.behind ? c.get(motif.behind)?.type : undefined;
      return { marks, lineId: TACTIC_REASON[secret], slots: { behind: PIECE_NAME[behind ?? 'k'] } };
    }
    default:
      return { marks, lineId: `hint.best.3.${s.kind ?? 'other'}`, slots: { piece } };
  }
}

function grownupHint(s: HintState, m: Move, c: Chess, facts: PositionFacts, ctx: HintContext): CoachPlan {
  const san = ctx.sanOf?.(s.uci) ?? m.san;
  const marks: Mark[] = [{ type: 'arrow-idea', from: m.from, to: m.to }];
  if (!facts.best) return { marks, lineId: 'hint.rules', slots: { san } };
  if (s.subject === 'mate') return { marks, lineId: 'hint.mate.3', slots: { san } };
  const pv = s.uci === facts.best.uci && facts.best.pv.length > 0 ? facts.best.pv : [s.uci];
  const line = formatMoves(facts.fen, pv);
  if (s.subject === 'check') return { marks, lineId: 'hint.check.3', slots: { san, line } };
  const scoreCp = engineLines(facts).find((l) => l.uci === s.uci)?.scoreCp ?? facts.best.scoreCp;
  const score = formatScore(scoreCp);
  const tactic = confirmedTactic(facts, s.uci);
  if (tactic) return { marks, lineId: 'hint.tactic', slots: { san, line, score, tactic: tacticPhrase(tactic.kind) } };
  switch (s.subject) {
    case 'take':
      return { marks, lineId: 'hint.take.3', slots: { san, line, score, victim: PIECE_NAME[m.captured ?? 'p'] } };
    case 'save': {
      const saved = s.focus ? c.get(s.focus)?.type : undefined;
      const guard = saveGuard(s, m, c);
      if (guard) marks.push(guard.mark);
      return { marks, lineId: `hint.save.3.${s.kind ?? 'move'}`, slots: { san, line, score, piece: PIECE_NAME[saved ?? m.piece] } };
    }
    default:
      return { marks, lineId: `hint.best.3.${s.kind ?? 'other'}`, slots: { san, line, score } };
  }
}

/**
 * The next hint for this position. Pass the state the last call returned (or undefined); a state
 * from another position starts a new ladder. Kid Mode climbs one step per press and repeats step 3;
 * Grown-Up Mode answers in one press. The plan has no line and no marks when there is nothing to
 * hint (not the player's turn, or the game is over).
 */
export function nextHint(
  state: HintState | undefined,
  facts: PositionFacts,
  mode: Mode,
  ctx: HintContext,
): { plan: CoachPlan; state: HintState } {
  const key = fenKey(facts.fen);
  const current =
    state && state.key === key && (!ctx.secret || state.secret === ctx.secret) ? state : chooseHint(facts, mode, ctx, key);
  const c = tryLoad(facts.fen);
  const m = c && current.subject !== 'none' ? legalByUci(c, current.uci) : null;
  if (!c || !m) return { plan: noLinePlan(), state: { ...current, subject: 'none' } };
  if (mode === 'grownup') {
    const next: HintState = { ...current, step: 3 };
    return { plan: finishPlan(grownupHint(next, m, c, facts, ctx), facts), state: next };
  }
  const next: HintState = { ...current, step: current.step >= 3 ? 3 : ((current.step + 1) as 1 | 2 | 3) };
  return { plan: finishPlan(kidStep(next, m, c, facts, ctx), facts), state: next };
}
