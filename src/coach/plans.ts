// The offline coach (DESIGN.md 7.5): intent + position facts -> plan { marks, line id, slots }.
// Marks are drawn the moment the plan exists and the line follows. Every statement traces to the
// PositionFacts or to the exchange calculation on its FEN (DESIGN.md 6.1).
import type { Chess, Move } from '../chess/rules';
import { findMove, flipTurn, kingSquare, opposite, parseUci, tryLoad } from '../chess/rules';
import { captureGain, capturesOnto, guards as guardsOf, threatsIn } from '../chess/exchange';
import type { Color, Motif, MotifKind, PieceSymbol, PositionFacts, Purpose, PurposeDetail, Square, Threat } from '../chess/types';
import { PIECE_NAME, PIECE_VALUE } from '../chess/types';
import { explainDemo, sequenceDemo, threatDemo } from './demos';
import { countWord, formatScore, NO_LINE, opponentLineId, renderLine, scoreWords, tacticPhrase } from './lines';
import type { CoachPlan, Mark, MarkType, Mode, ParsedIntent } from './types';

export interface PlanContext {
  facts: PositionFacts;
  mode: Mode;
  /** the opponent's name for `{opp}`, e.g. "Sleepy Cub" */
  oppName: string;
  /** opponent level 1 to 5. At 5 the opponent is Ollie, so lines about its moves say "I" */
  level: number;
  /** the square of the piece in the player's hand */
  selected?: Square;
  /** where the player's last move landed */
  lastMovedSquare?: Square;
  /** how many times this question was asked in this position, this one included. TAKE: 1 asks, 2 or "Show me" shows */
  pressCount?: number;
  /** SAN of a player move in facts.fen. Optional: chess.js gives it when absent */
  sanOf?: (uci: string) => string;
}

const MAX = { danger: 3, arrows: 2, guards: 4, dots: 8 } as const;

const name = (p: PieceSymbol): string => PIECE_NAME[p];
const ring = (type: MarkType, square: Square): Mark => ({ type, square });
const link = (type: MarkType, from: Square, to: Square): Mark => ({ type, from, to });

export function noLinePlan(): CoachPlan {
  return { marks: [], lineId: NO_LINE, slots: {} };
}

/** The position with `side` to move: the real one, or with the side to move swapped (null in check). */
export function positionFor(fen: string, side: Color): Chess | null {
  const c = tryLoad(fen);
  if (!c) return null;
  if (c.turn() === side) return c;
  const flipped = flipTurn(fen);
  return flipped ? tryLoad(flipped) : null;
}

/** The legal move a UCI string names in `c`, or null. */
export function legalByUci(c: Chess, uci: string): Move | null {
  const p = parseUci(uci);
  return p ? (findMove(c, p.from, p.to, p.promotion) ?? null) : null;
}

/** "4.O-O Nf6 5.d3": up to `max` moves of a line, compact so sentence splitting stays exact. */
export function formatMoves(fen: string, ucis: readonly string[], max = 3): string {
  const c = tryLoad(fen);
  if (!c) return '';
  let moveNo = Number(fen.split(' ')[5]) || 1;
  const out: string[] = [];
  for (const uci of ucis.slice(0, max)) {
    const side = c.turn();
    const m = legalByUci(c, uci);
    if (!m) break;
    c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    if (side === 'w') out.push(`${moveNo}.${m.san}`);
    else {
      out.push(out.length === 0 ? `${moveNo}...${m.san}` : m.san);
      moveNo++;
    }
  }
  return out.join(' ');
}

/**
 * The player's engine score in centipawns, or null without engine facts. buildPositionFacts already
 * gives `best` and `alternatives` from the player's side, whoever is to move.
 */
export function playerScoreCp(facts: PositionFacts): number | null {
  return facts.best ? facts.best.scoreCp : null;
}

/** The engine lines as one list, best first: `best` plus `alternatives`, each move once. */
export function engineLines(facts: PositionFacts): { uci: string; san: string; scoreCp: number }[] {
  if (!facts.best) return [];
  const seen = new Set<string>([facts.best.uci]);
  const rest: { uci: string; san: string; scoreCp: number }[] = [];
  for (const l of facts.alternatives) {
    if (seen.has(l.uci)) continue;
    seen.add(l.uci);
    rest.push(l);
  }
  rest.sort((a, b) => b.scoreCp - a.scoreCp);
  return [{ uci: facts.best.uci, san: facts.best.san, scoreCp: facts.best.scoreCp }, ...rest];
}

const TACTICS: ReadonlySet<MotifKind> = new Set<MotifKind>([
  'fork',
  'pin',
  'pinToPiece',
  'skewer',
  'discoveredCheck',
  'doubleCheck',
  'discoveredAttack',
]);

/** Threats highest gain first (the order exchange.threats() gives), whatever order they came in. */
export function byGain(threats: readonly Threat[]): Threat[] {
  return [...threats].sort((a, b) => b.gain - a.gain);
}

/** A confirmed tactic the player could play with this move (DESIGN.md 6.6), if any. */
export function confirmedTactic(facts: PositionFacts, uci: string): Motif | undefined {
  return facts.motifs.find(
    (m) => m.status === 'available' && m.confirmed && m.by === facts.player && m.move.uci === uci && TACTICS.has(m.kind),
  );
}

// ---------------------------------------------------------------------------------------------
// Marks: limits (DESIGN.md 3.6) and fact ids for the optional language model (7.8).

/** Keeps at most 3 danger rings, 2 arrows, 4 guard lines and 8 dots, first ones first, no repeats. */
export function limitMarks(marks: readonly Mark[]): Mark[] {
  const count = { danger: 0, arrows: 0, guards: 0, dots: 0 };
  const seen = new Set<string>();
  const out: Mark[] = [];
  for (const m of marks) {
    const id = factIdOf(m);
    if (seen.has(id)) continue;
    seen.add(id);
    if (m.type === 'danger' && ++count.danger > MAX.danger) continue;
    if ((m.type === 'arrow-idea' || m.type === 'arrow-attack') && ++count.arrows > MAX.arrows) continue;
    if (m.type === 'guard' && ++count.guards > MAX.guards) continue;
    if ((m.type === 'safe' || m.type === 'unsafe') && ++count.dots > MAX.dots) continue;
    out.push(m);
  }
  return out;
}

const FACT_MARKS: ReadonlySet<MarkType> = new Set<MarkType>([
  'arrow-idea',
  'arrow-attack',
  'danger',
  'target',
  'safe',
  'unsafe',
  'guard',
  'check',
  'shimmer',
  'focus',
]);

/**
 * A stable id for a mark: "danger:g5", "arrow-attack:d8-g5", "guard:d1-d3", "shimmer:a1,b1".
 * A plan's factIds use these, so the model's `show` list turns back into marks with markOfFactId.
 */
export function factIdOf(mark: Mark): string {
  if (mark.from && mark.to) return `${mark.type}:${mark.from}-${mark.to}`;
  if (mark.squares) return `${mark.type}:${mark.squares.join(',')}`;
  const tail = mark.piece ? `:${mark.piece}` : mark.n !== undefined ? `:${mark.n}` : '';
  return `${mark.type}:${mark.square ?? ''}${tail}`;
}

/** The mark a fact id stands for, or null when the id is not one a plan hands out. */
export function markOfFactId(id: string): Mark | null {
  const m = /^([a-z-]+):(.+)$/.exec(id);
  if (!m || !FACT_MARKS.has(m[1] as MarkType)) return null;
  const type = m[1] as MarkType;
  const pair = /^([a-h][1-8])-([a-h][1-8])$/.exec(m[2]);
  if (pair) return { type, from: pair[1] as Square, to: pair[2] as Square };
  if (/^[a-h][1-8](?:,[a-h][1-8])+$/.test(m[2])) return { type, squares: m[2].split(',') as Square[] };
  if (/^[a-h][1-8]$/.test(m[2])) return { type, square: m[2] as Square };
  return null;
}

/** Fact ids for what the facts say about danger and chances, so the model can point at them. */
function relatedFactIds(facts: PositionFacts): string[] {
  const ids: string[] = [];
  for (const t of facts.myDanger) ids.push(`danger:${t.victimSquare}`, `arrow-attack:${t.from}-${t.to}`);
  for (const t of facts.myChances) ids.push(`target:${t.victimSquare}`, `arrow-idea:${t.from}-${t.to}`);
  const best = facts.best && facts.turn === facts.player ? parseUci(facts.best.uci) : null;
  if (best) ids.push(`arrow-idea:${best.from}-${best.to}`);
  return ids;
}

/** Applies the mark limits and attaches the fact ids a language model may name. */
export function finishPlan(plan: CoachPlan, facts: PositionFacts): CoachPlan {
  const marks = limitMarks(plan.marks);
  const own = marks.filter((m) => FACT_MARKS.has(m.type)).map(factIdOf);
  return { ...plan, marks, factIds: [...new Set([...own, ...relatedFactIds(facts)])] };
}

// ---------------------------------------------------------------------------------------------
// Rule facts only, for when the engine is down (DESIGN.md 6.2).

function plainBonus(m: Move, side: Color): number {
  if (m.isKingsideCastle() || m.isQueensideCastle()) return 0.3;
  const firstRank = side === 'w' ? '1' : '8';
  if ((m.piece === 'n' || m.piece === 'b') && m.from[1] === firstRank && m.to[1] !== firstRank) return 0.2;
  if (m.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(m.to)) return 0.1;
  return 0;
}

/**
 * A move picked from rule facts alone: a mate in one first, then the best balance of what the move
 * captures against what the other side can then win (exchange calculation), never allowing a mate
 * in one when another move avoids it. Ties go to castling, then development, then a centre pawn.
 */
export function ruleBestMove(c: Chess): Move | null {
  const side = c.turn();
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const m of c.moves({ verbose: true })) {
    let score = (m.captured ? PIECE_VALUE[m.captured] : 0) + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0);
    c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    if (c.isCheckmate()) score += 1000;
    else {
      score -= threatsIn(c)[0]?.gain ?? 0;
      if (c.moves({ verbose: true }).some((r) => r.san.endsWith('#'))) score -= 500;
    }
    c.undo();
    score += plainBonus(m, side);
    if (score > bestScore) {
      best = m;
      bestScore = score;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// SAFE

function pieceOf(c: Chess, sq: Square | undefined, color: Color): PieceSymbol | null {
  if (!sq) return null;
  const p = c.get(sq);
  return p && p.color === color ? p.type : null;
}

/** The piece is the one named, else the one selected, else the one just moved, else none (all). */
function safeSquare(intent: ParsedIntent, ctx: PlanContext, c: Chess): Square | null {
  const { facts, selected, lastMovedSquare } = ctx;
  const player = facts.player;
  if (intent.square) {
    const p = pieceOf(c, intent.square, player);
    if (p && (!intent.piece || p === intent.piece)) return intent.square;
  }
  if (intent.piece) {
    const squares = c.findPiece({ type: intent.piece, color: player });
    // A piece he no longer has: answer for all his pieces instead.
    if (squares.length === 0) return null;
    const endangered = byGain(facts.myDanger).find((t) => squares.includes(t.victimSquare));
    if (endangered) return endangered.victimSquare;
    if (selected && squares.includes(selected)) return selected;
    if (lastMovedSquare && squares.includes(lastMovedSquare)) return lastMovedSquare;
    const opp = positionFor(facts.fen, opposite(player));
    const attacked = opp ? squares.find((s) => capturesOnto(opp, s).length > 0) : undefined;
    return attacked ?? squares[0];
  }
  if (pieceOf(c, selected, player)) return selected ?? null;
  if (pieceOf(c, lastMovedSquare, player)) return lastMovedSquare ?? null;
  return null;
}

function guardSquares(facts: PositionFacts, sq: Square): Square[] {
  const listed = facts.guards[sq];
  return (listed && listed.length > 0 ? listed : guardsOf(facts.fen, sq)).slice(0, MAX.guards);
}

function cheapestPieceAt(c: Chess, squares: readonly Square[]): PieceSymbol | null {
  let best: PieceSymbol | null = null;
  for (const s of squares) {
    const p = c.get(s);
    if (p && (!best || PIECE_VALUE[p.type] < PIECE_VALUE[best])) best = p.type;
  }
  return best;
}

function safePiecePlan(sq: Square, ctx: PlanContext, c: Chess): CoachPlan {
  const { facts } = ctx;
  const piece = c.get(sq)?.type ?? 'p';
  const slots: Record<string, string> = { piece: name(piece), sq };
  const oppView = positionFor(facts.fen, opposite(facts.player));
  // Legal enemy captures onto the square, cheapest attacker first (pins already respected).
  const caps = oppView ? capturesOnto(oppView, sq) : [];
  const attackers: { from: Square; piece: PieceSymbol; san?: string }[] = [];
  for (const m of caps) if (!attackers.some((a) => a.from === m.from)) attackers.push({ from: m.from, piece: m.piece, san: m.san });
  const dangers = byGain(facts.myDanger.filter((t) => t.victimSquare === sq));
  for (const t of [...dangers].sort((a, b) => PIECE_VALUE[a.attackerPiece] - PIECE_VALUE[b.attackerPiece])) {
    if (attackers.some((a) => a.from === t.from)) continue;
    const san = oppView ? findMove(oppView, t.from, t.to)?.san : undefined;
    attackers.push({ from: t.from, piece: t.attackerPiece, san: san ?? `${t.from}${t.to}` });
  }
  const guards = guardSquares(facts, sq);
  const guardLines = guards.map((g) => link('guard', g, sq));

  if (dangers.length > 0) {
    const kind = dangers[0].kind;
    const first = attackers[0];
    slots.attacker = name(first.piece);
    slots.reply = first.san ?? `${first.from}${sq}`;
    const marks: Mark[] = [ring('danger', sq)];
    const demo = threatDemo(facts.fen, `${first.from}${sq}`, facts.player, guards[0] ? `${guards[0]}${sq}` : undefined) ?? undefined;
    if (kind === 'free') {
      marks.push(link('arrow-attack', first.from, sq));
      return { marks, lineId: 'safe.free', slots, ...(demo ? { demo } : {}) };
    }
    if (kind === 'bullied') {
      marks.push(link('arrow-attack', first.from, sq), ...guardLines);
      return { marks, lineId: 'safe.bullied', slots, ...(demo ? { demo } : {}) };
    }
    marks.push(...attackers.slice(0, MAX.arrows).map((a) => link('arrow-attack', a.from, sq)), ...guardLines);
    return { marks, lineId: 'safe.outnumbered', slots, ...(demo ? { demo } : {}) };
  }

  const guard = cheapestPieceAt(c, guards);
  if (attackers.length > 0 && guard) {
    slots.attacker = name(attackers[0].piece);
    slots.guard = name(guard);
    const demo = threatDemo(facts.fen, `${attackers[0].from}${sq}`, facts.player, guards[0] ? `${guards[0]}${sq}` : undefined) ?? undefined;
    return { marks: [link('arrow-attack', attackers[0].from, sq), ...guardLines], lineId: 'safe.guarded', slots, ...(demo ? { demo } : {}) };
  }
  return { marks: [ring('shimmer', sq)], lineId: 'safe.clear', slots };
}

function uniqueVictims(threats: readonly Threat[]): Threat[] {
  const out: Threat[] = [];
  for (const t of threats) if (!out.some((o) => o.victimSquare === t.victimSquare)) out.push(t);
  return out;
}

function playerSquares(c: Chess, player: Color): Square[] {
  const out: Square[] = [];
  for (const row of c.board()) for (const p of row) if (p && p.color === player) out.push(p.square);
  return out;
}

function safeAllPlan(ctx: PlanContext, c: Chess): CoachPlan {
  const victims = uniqueVictims(byGain(ctx.facts.myDanger));
  if (victims.length === 0) {
    return { marks: [{ type: 'shimmer', squares: playerSquares(c, ctx.facts.player) }], lineId: 'safe.all.none', slots: {} };
  }
  if (victims.length === 1) {
    const t = victims[0];
    const demo = threatDemo(ctx.facts.fen, `${t.from}${t.victimSquare}`, ctx.facts.player) ?? undefined;
    return {
      marks: [ring('danger', t.victimSquare)],
      lineId: 'safe.all.one',
      slots: { piece: name(t.victimPiece), sq: t.victimSquare },
      ...(demo ? { demo } : {}),
    };
  }
  const top = [...victims]
    .sort((a, b) => PIECE_VALUE[b.victimPiece] - PIECE_VALUE[a.victimPiece] || b.gain - a.gain)
    .slice(0, MAX.danger);
  const demo = top[0] ? (threatDemo(ctx.facts.fen, `${top[0].from}${top[0].victimSquare}`, ctx.facts.player) ?? undefined) : undefined;
  return {
    marks: top.map((t) => ring('danger', t.victimSquare)),
    lineId: 'safe.all.many',
    slots: { count: countWord(victims.length) },
    ...(demo ? { demo } : {}),
  };
}

function safePlan(intent: ParsedIntent, ctx: PlanContext): CoachPlan {
  const { facts } = ctx;
  const c = tryLoad(facts.fen);
  if (!c) return noLinePlan();
  if (facts.inCheck || (c.turn() === facts.player && c.inCheck())) {
    const k = kingSquare(c, facts.player);
    return { marks: k ? [ring('check', k)] : [], lineId: 'safe.check', slots: {} };
  }
  const sq = safeSquare(intent, ctx, c);
  return sq ? safePiecePlan(sq, ctx, c) : safeAllPlan(ctx, c);
}

// ---------------------------------------------------------------------------------------------
// TAKE

function playerSan(ctx: PlanContext, c: Chess | null, from: Square, to: Square): string {
  const m = c ? findMove(c, from, to) : undefined;
  const uci = m ? `${m.from}${m.to}${m.promotion ?? ''}` : `${from}${to}`;
  return ctx.sanOf?.(uci) ?? m?.san ?? uci;
}

/** The best even trade: engine order first, then the most valuable victim, then the cheapest attacker. */
function bestTrade(ctx: PlanContext, c: Chess): Move | null {
  const order = engineLines(ctx.facts).map((l) => l.uci);
  const rank = (m: Move): number => {
    const i = order.indexOf(`${m.from}${m.to}${m.promotion ?? ''}`);
    return i < 0 ? Infinity : i;
  };
  const trades = c
    .moves({ verbose: true })
    .filter((m) => m.isCapture() && (!m.promotion || m.promotion === 'q') && captureGain(c, m) === 0);
  trades.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      PIECE_VALUE[b.captured ?? 'p'] - PIECE_VALUE[a.captured ?? 'p'] ||
      PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece],
  );
  return trades[0] ?? null;
}

function takePlan(ctx: PlanContext): CoachPlan {
  const { facts, oppName, level } = ctx;
  const mine = positionFor(facts.fen, facts.player);
  // A free piece: gain 2 or more, or a free pawn (nothing takes back, so "take.none" would be untrue).
  const open = byGain(facts.myChances).find((t) => t.gain >= 2 || t.kind === 'free');
  if (open) {
    if ((ctx.pressCount ?? 1) <= 1) {
      return { marks: [], lineId: opponentLineId('take.ask', level), slots: { opp: oppName }, ask: true, followUp: 'show-me' };
    }
    return {
      marks: [ring('target', open.victimSquare), link('arrow-idea', open.from, open.to)],
      lineId: 'take.show',
      slots: {
        piece: name(open.attackerPiece),
        victim: name(open.victimPiece),
        san: playerSan(ctx, mine, open.from, open.to),
      },
    };
  }
  const trade = mine ? bestTrade(ctx, mine) : null;
  if (trade) {
    return {
      marks: [link('arrow-idea', trade.from, trade.to)],
      lineId: opponentLineId('take.trade', level),
      slots: {
        victim: name(trade.captured ?? 'p'),
        opp: oppName,
        san: ctx.sanOf?.(`${trade.from}${trade.to}${trade.promotion ?? ''}`) ?? trade.san,
      },
    };
  }
  return { marks: [], lineId: 'take.none', slots: {} };
}

// ---------------------------------------------------------------------------------------------
// WHY

function whyPlan(ctx: PlanContext): CoachPlan {
  const { facts, oppName, level } = ctx;
  const mv = facts.lastOpponentMove;
  if (!mv) return { marks: [], lineId: opponentLineId('why.none', level), slots: { opp: oppName } };
  const c = tryLoad(facts.fen);
  const pieceAt = (sq: Square | undefined): PieceSymbol | undefined => (sq && c ? c.get(sq)?.type : undefined);
  const purpose: Purpose = mv.purposes[0] ?? 'improved-piece';
  const d: PurposeDetail = (mv.details ?? []).find((x) => x.purpose === purpose) ?? { purpose, piece: mv.piece };
  const slots: Record<string, string> = { opp: oppName, san: mv.san, piece: name(d.piece ?? mv.piece) };
  if (mv.captured) slots.captured = name(mv.captured);
  const marks: Mark[] = [];
  // When the facts lack a square the line needs, say the plain thing that is still true.
  let said: Purpose = purpose;

  const conceptByPurpose: Partial<Record<Purpose, { chip: string; term: string }>> = {
    fork: { chip: 'Fork', term: 'fork' },
    pin: { chip: 'Pin', term: 'pin' },
    skewer: { chip: 'Skewer', term: 'skewer' },
    'discovered-attack': { chip: 'Discovered attack', term: 'discovered' },
    'threatens-mate': { chip: 'Checkmate threat', term: 'checkmate' },
    'early-queen': { chip: 'Early queen', term: 'develop' },
    'pawn-chases-piece': { chip: 'Pawn attack', term: 'pawn' },
    'gave-check': { chip: 'Check', term: 'check' },
    'took-free-piece': { chip: 'Free capture', term: 'capture' },
    traded: { chip: 'Trade', term: 'trade' },
    'took-piece': { chip: 'Capture', term: 'capture' },
    'attacks-free-piece': { chip: 'Threat', term: 'protect' },
    'attacks-piece': { chip: 'Attack', term: 'attack' },
    'guards-piece': { chip: 'Defend', term: 'defend' },
    castled: { chip: 'Castle', term: 'castle' },
    promoted: { chip: 'Promote', term: 'promote' },
    'opened-line': { chip: 'Open line', term: 'line' },
    developed: { chip: 'Develop', term: 'develop' },
    'took-centre': { chip: 'Center', term: 'center' },
    'controls-centre': { chip: 'Center', term: 'center' },
    'prepares-castling': { chip: 'Prepare castle', term: 'castle' },
    'connects-rooks': { chip: 'Connect rooks', term: 'rooks' },
    'rook-to-open-file': { chip: 'Open file', term: 'file' },
  };

  switch (purpose) {
    case 'fork': {
      const from = d.from ?? mv.to;
      for (const target of (d.targets ?? []).slice(0, MAX.arrows)) {
        marks.push(link('arrow-attack', from, target), ring('danger', target));
      }
      break;
    }
    case 'pin':
    case 'skewer': {
      const from = d.from ?? mv.to;
      const pinned = d.pinnedSquare ?? d.victimSquare ?? d.to;
      const behind = d.behindSquare;
      const victim = d.victimPiece ?? pieceAt(pinned);
      const back = d.behindPiece ?? pieceAt(behind);
      if (!pinned || !victim || !back) {
        said = 'improved-piece';
        break;
      }
      marks.push(link('arrow-attack', from, pinned), ring('danger', pinned));
      slots.victim = name(victim);
      slots.behind = name(back);
      break;
    }
    case 'discovered-attack': {
      const behind = d.behindSquare ?? d.from;
      const behindPiece = d.behindPiece ?? pieceAt(behind);
      const target = d.victimSquare ?? d.to;
      if (!behindPiece) {
        said = 'improved-piece';
        break;
      }
      slots.behind = name(behindPiece);
      if (behind && target && behind !== target) marks.push(link('arrow-attack', behind, target));
      break;
    }
    case 'threatens-mate': {
      const from = d.from ?? mv.to;
      const to = d.to ?? d.victimSquare;
      if (from && to && from !== to) marks.push(link('arrow-attack', from, to));
      if (d.victimSquare) marks.push(ring('danger', d.victimSquare));
      slots.reply = d.threatSan ?? mv.san;
      break;
    }
    case 'pawn-chases-piece': {
      const from = d.from ?? mv.to;
      const to = d.victimSquare ?? d.to;
      const victim = d.victimPiece ?? pieceAt(to);
      if (!to || !victim) {
        said = 'improved-piece';
        break;
      }
      marks.push(link('arrow-attack', from, to), ring('danger', to));
      slots.victim = name(victim);
      break;
    }
    case 'early-queen': {
      marks.push(ring('focus', mv.to));
      break;
    }
    case 'attacks-free-piece':
    case 'attacks-piece': {
      const from = d.from ?? mv.to;
      const to = d.victimSquare ?? d.to;
      const victim = d.victimPiece ?? pieceAt(to);
      if (!to || !victim) {
        said = 'improved-piece';
        break;
      }
      marks.push(link('arrow-attack', from, to));
      slots.victim = name(victim);
      slots.sq = to;
      const attacker = pieceAt(from);
      if (attacker) slots.piece = name(attacker);
      break;
    }
    case 'guards-piece': {
      const from = d.from ?? mv.to;
      const to = d.guardSquare ?? d.to;
      const guarded = d.guardPiece ?? pieceAt(to);
      if (!to || !guarded) {
        said = 'improved-piece';
        break;
      }
      marks.push(link('guard', from, to));
      slots.guard = name(guarded);
      break;
    }
    case 'gift': {
      const open = d.victimSquare ?? d.to ?? byGain(facts.myChances)[0]?.victimSquare;
      if (open) marks.push(ring('target', open));
      break;
    }
    case 'gave-check': {
      const k = c ? kingSquare(c, facts.player) : null;
      if (k && c) {
        marks.push(ring('check', k));
        const opp = opposite(facts.player);
        const named = d.from && d.from !== k && c.get(d.from)?.color === opp ? d.from : undefined;
        const checker = named ?? c.attackers(k, opp)[0];
        if (checker) marks.push(link('arrow-attack', checker, k));
      }
      break;
    }
    case 'opened-line': {
      const behind = d.behindSquare ?? d.from;
      const behindPiece = d.behindPiece ?? pieceAt(behind);
      if (!behindPiece) {
        said = 'improved-piece';
        break;
      }
      slots.behind = name(behindPiece);
      const target = d.victimSquare ?? d.to;
      if (behind && target && behind !== target) marks.push(link('arrow-attack', behind, target));
      break;
    }
    case 'took-free-piece':
    case 'traded':
    case 'took-piece':
      if (!mv.captured) said = 'improved-piece';
      break;
    case 'promoted':
      slots.promotion = name(mv.promotion ?? 'q');
      break;
    default:
      break;
  }
  // If the opponent's move enters a named chess opening (and wasn't a tactic, check, capture, or early queen),
  // name the real opening clearly!
  const openingEligible =
    mv.opening &&
    (said === 'developed' || said === 'took-centre' || said === 'controls-centre' || said === 'improved-piece' || said === 'prepares-castling');
  if (openingEligible && mv.opening) {
    const op = mv.opening;
    const grownupDetail = op.grownupIdea
      ? `${mv.san} enters the ${op.name} (${op.eco}). ${op.grownupIdea}`
      : `${mv.san} enters the ${op.name} (${op.eco}).`;
    const kidText = `${oppName} played the ${op.family}! Fight for the center and develop your pieces.`;
    const pv = facts.best?.pv && facts.best.pv.length > 0 ? facts.best.pv : facts.best ? [facts.best.uci] : [];
    const demo = facts.turn === facts.player && pv.length > 0 ? (sequenceDemo(facts.fen, pv, facts.player, 3) ?? undefined) : undefined;
    return {
      marks: [link('arrow-idea', mv.from, mv.to)],
      lineId: opponentLineId(`why.${said}`, level),
      slots,
      directText: ctx.mode === 'grownup' ? grownupDetail : kidText,
      concept: { chip: op.family, term: op.family.toLowerCase(), detail: grownupDetail },
      ...(demo ? { demo } : {}),
    };
  }

  // Build a "Watch why" animation: show the opponent's threat if they created one, else the player's best continuation
  let whyDemo = undefined;
  const topDanger = byGain(facts.myDanger).find((t) => t.from === mv.to) ?? byGain(facts.myDanger)[0];
  if (d.from && (d.victimSquare ?? d.to) && (said === 'threatens-mate' || said === 'attacks-free-piece' || said === 'attacks-piece' || said === 'fork' || said === 'pawn-chases-piece')) {
    whyDemo = threatDemo(facts.fen, `${d.from}${d.victimSquare ?? d.to}`, facts.player) ?? undefined;
  } else if (topDanger) {
    whyDemo = threatDemo(facts.fen, `${topDanger.from}${topDanger.victimSquare}`, facts.player) ?? undefined;
  } else if (facts.turn === facts.player && facts.best) {
    const pv = facts.best.pv.length > 0 ? facts.best.pv : [facts.best.uci];
    whyDemo = sequenceDemo(facts.fen, pv, facts.player, 3) ?? undefined;
  }

  const concept = conceptByPurpose[said];
  const grownupDetail = renderLine(opponentLineId(`why.${said}`, level), 'grownup', slots);
  return {
    marks,
    lineId: opponentLineId(`why.${said}`, level),
    slots,
    ...(concept ? { concept: { ...concept, detail: grownupDetail } } : {}),
    ...(whyDemo ? { demo: whyDemo } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// WINNING

function materialWords(diff: number): string {
  if (diff === 0) return 'level material';
  return `${diff > 0 ? '+' : ''}${diff} in material`;
}

function winningPlan(ctx: PlanContext): CoachPlan {
  const { facts, mode, oppName, level } = ctx;
  const diff = facts.material.mine - facts.material.theirs;
  if (mode === 'kid') {
    if (diff >= 2) return { marks: [], lineId: 'winning.ahead', slots: {} };
    if (diff <= -2) return { marks: [], lineId: opponentLineId('winning.behind', level), slots: { opp: oppName } };
    return { marks: [], lineId: 'winning.even', slots: {} };
  }
  const cp = playerScoreCp(facts);
  if (cp === null) {
    const side = diff > 0 ? 'ahead' : diff < 0 ? 'behind' : 'even';
    return { marks: [], lineId: `winning.${side}`, slots: { score: materialWords(diff) } };
  }
  const { side, words } = scoreWords(cp);
  const number = formatScore(cp);
  const score = side === 'even' || Math.abs(cp) >= 9000 ? number : `${number} (${words})`;
  return { marks: [], lineId: `winning.${side}`, slots: { score } };
}

// ---------------------------------------------------------------------------------------------
// EXPLAIN

function explainPlan(intent: ParsedIntent, ctx: PlanContext): CoachPlan {
  const topic = intent.topic;
  if (!topic) return { marks: [], lineId: 'ask.other', slots: {} };
  if (
    topic === 'check' ||
    topic === 'checkmate' ||
    topic === 'stalemate' ||
    topic === 'skewer' ||
    topic === 'discoveredAttack' ||
    topic === 'develop' ||
    topic === 'center' ||
    topic === 'trade'
  ) {
    return { marks: [], lineId: `explain.${topic}`, slots: {} };
  }
  // The board demo comes from explainDemo(); its line and slots are the answer.
  const demo = explainDemo(topic, ctx.facts.fen, ctx.facts.player, ctx.facts.motifs);
  if (demo) return { marks: [], lineId: demo.lineId, slots: demo.slots };
  if (topic.length === 1) return { marks: [], lineId: 'explain.piece', slots: { piece: name(topic as PieceSymbol) } };
  return { marks: [], lineId: 'ask.other', slots: {} };
}

// ---------------------------------------------------------------------------------------------
// Grown-Up: BEST, THREAT, POSITION

function bestPlan(ctx: PlanContext): CoachPlan {
  const { facts } = ctx;
  const c = tryLoad(facts.fen);
  if (!c || c.turn() !== facts.player || c.moves().length === 0) return noLinePlan();
  if (!facts.best) {
    const m = ruleBestMove(c);
    if (!m) return noLinePlan();
    return { marks: [link('arrow-idea', m.from, m.to)], lineId: 'best.rules', slots: { san: m.san } };
  }
  const m = legalByUci(c, facts.best.uci);
  if (!m) return noLinePlan();
  const slots: Record<string, string> = {
    san: ctx.sanOf?.(facts.best.uci) ?? m.san,
    score: formatScore(facts.best.scoreCp),
    line: formatMoves(facts.fen, facts.best.pv.length > 0 ? facts.best.pv : [facts.best.uci]),
  };
  const tactic = confirmedTactic(facts, facts.best.uci);
  if (tactic) slots.tactic = tacticPhrase(tactic.kind);
  const pv = facts.best.pv.length > 0 ? facts.best.pv : [facts.best.uci];
  const demo = sequenceDemo(facts.fen, pv, facts.player, 3) ?? undefined;
  return { marks: [link('arrow-idea', m.from, m.to)], lineId: tactic ? 'best.tactic' : 'best.move', slots, ...(demo ? { demo } : {}) };
}

/** The first move that mates, for the side to move in `c`. */
function mateInOne(c: Chess): Move | null {
  return c.moves({ verbose: true }).find((m) => m.san.endsWith('#')) ?? null;
}

function threatPlan(ctx: PlanContext): CoachPlan {
  const { facts } = ctx;
  const c = tryLoad(facts.fen);
  if (!c) return noLinePlan();
  const player = facts.player;
  const opp = opposite(player);
  const king = kingSquare(c, player);
  if (king && c.turn() === player && c.inCheck()) {
    const checker = c.attackers(king, opp)[0];
    const piece = checker ? c.get(checker)?.type : undefined;
    if (checker && piece) {
      return {
        marks: [ring('check', king), link('arrow-attack', checker, king)],
        lineId: 'threat.check',
        slots: { attacker: name(piece), sq: checker },
      };
    }
  }
  const oppView = positionFor(facts.fen, opp);
  const mate = oppView ? mateInOne(oppView) : null;
  if (mate && king) {
    const demo = threatDemo(facts.fen, `${mate.from}${mate.to}${mate.promotion ?? ''}`, player) ?? undefined;
    return {
      marks: [link('arrow-attack', mate.from, mate.to), ring('check', king)],
      lineId: 'threat.mate',
      slots: { reply: mate.san },
      ...(demo ? { demo } : {}),
    };
  }
  const dangers = byGain(facts.myDanger);
  const t = dangers[0];
  if (t) {
    const reply = (oppView ? findMove(oppView, t.from, t.to)?.san : undefined) ?? `${t.from}${t.to}`;
    const rings = uniqueVictims(dangers).map((v) => ring('danger', v.victimSquare));
    const demo = threatDemo(facts.fen, `${t.from}${t.victimSquare}`, player) ?? undefined;
    return {
      marks: [link('arrow-attack', t.from, t.to), ...rings],
      lineId: 'threat.capture',
      slots: { reply, piece: name(t.victimPiece), sq: t.victimSquare },
      ...(demo ? { demo } : {}),
    };
  }
  return { marks: [], lineId: 'threat.none', slots: {} };
}

function positionPlan(ctx: PlanContext): CoachPlan {
  const { facts } = ctx;
  const say = (id: string, slots: Record<string, string> = {}): string => renderLine(id, 'grownup', slots);
  const parts: string[] = [];
  const marks: Mark[] = [];
  const playersTurn = facts.turn === facts.player;
  if (facts.inCheck) parts.push(say('position.check'));
  if (facts.opening) parts.push(say('position.opening', { opening: facts.opening.name }));

  const cp = playerScoreCp(facts);
  if (cp !== null && playersTurn) {
    const { side, words } = scoreWords(cp);
    parts.push(side === 'even' ? say('position.even', { score: formatScore(cp) }) : say('position.eval', { words, score: formatScore(cp) }));
  } else {
    const diff = facts.material.mine - facts.material.theirs;
    const points = `${Math.abs(diff)} point${Math.abs(diff) === 1 ? '' : 's'}`;
    parts.push(diff === 0 ? say('position.material.even') : say(diff > 0 ? 'position.material.ahead' : 'position.material.behind', { points }));
  }

  const danger = byGain(facts.myDanger)[0];
  const chance = byGain(facts.myChances)[0];
  if (danger) {
    parts.push(say('position.danger', { piece: name(danger.victimPiece), sq: danger.victimSquare }));
    marks.push(ring('danger', danger.victimSquare), link('arrow-attack', danger.from, danger.to));
  } else if (chance) {
    const mine = positionFor(facts.fen, facts.player);
    parts.push(say('position.chance', { san: playerSan(ctx, mine, chance.from, chance.to), victim: name(chance.victimPiece), sq: chance.victimSquare }));
    marks.push(ring('target', chance.victimSquare), link('arrow-idea', chance.from, chance.to));
  }

  if (facts.best && playersTurn) {
    const c = tryLoad(facts.fen);
    const m = c ? legalByUci(c, facts.best.uci) : null;
    if (m) {
      const tactic = confirmedTactic(facts, facts.best.uci);
      const san = ctx.sanOf?.(facts.best.uci) ?? m.san;
      parts.push(tactic ? say('position.best.tactic', { san, tactic: tacticPhrase(tactic.kind) }) : say('position.best', { san }));
      marks.push(link('arrow-idea', m.from, m.to));
    }
  }
  return { marks, lineId: 'position.summary', slots: { summary: parts.slice(0, 4).join(' ') } };
}

// ---------------------------------------------------------------------------------------------

/**
 * The offline plan for an intent (DESIGN.md 7.5). HINT goes through nextHint() in hintLadder.ts,
 * because a hint has steps. STOP, UNDO, NEW_GAME and REPEAT are actions for the app, so their plan
 * has no line. OTHER gives the "I can help with these." line (the app then opens the tiles).
 * For EXPLAIN, explainDemo() in demos.ts gives the board demo that goes with the line.
 */
export function planFor(intent: ParsedIntent, ctx: PlanContext): CoachPlan {
  const grownup = ctx.mode === 'grownup';
  switch (intent.intent) {
    case 'SAFE':
      return finishPlan(safePlan(intent, ctx), ctx.facts);
    case 'TAKE':
      return finishPlan(takePlan(ctx), ctx.facts);
    case 'WHY':
      return finishPlan(whyPlan(ctx), ctx.facts);
    case 'WINNING':
      return finishPlan(winningPlan(ctx), ctx.facts);
    case 'EXPLAIN':
      return finishPlan(explainPlan(intent, ctx), ctx.facts);
    case 'BEST':
      return grownup ? finishPlan(bestPlan(ctx), ctx.facts) : noLinePlan();
    case 'THREAT':
      return finishPlan(grownup ? threatPlan(ctx) : safePlan({ intent: 'SAFE', text: intent.text }, ctx), ctx.facts);
    case 'POSITION':
      return finishPlan(grownup ? positionPlan(ctx) : winningPlan(ctx), ctx.facts);
    case 'OTHER':
      return { marks: [], lineId: 'ask.other', slots: {} };
    default:
      return noLinePlan();
  }
}
