// PositionFacts for coach tests, built from the exchange calculation (src/chess/exchange.ts) plus
// engine lines written by hand or read from the real engine. It does not use src/chess/facts.ts.
import { guards, inDanger, threats } from '../../../src/chess/exchange';
import { flipTurn, load, materialPoints, opposite, playUci, sanOf } from '../../../src/chess/rules';
import type { Color, Motif, MoveFacts, PositionFacts, Purpose, PurposeDetail, Square } from '../../../src/chess/types';
import type { EngineWorker } from '../../../src/engine/EngineWorker';

export interface FactsOptions {
  /** defaults to the side to move */
  player?: Color;
  /** scoreCp from the side to move, as the engine reports it; stored from the player's side like buildPositionFacts */
  best?: { uci: string; scoreCp: number; pv?: string[] };
  alternatives?: { uci: string; scoreCp: number }[];
  lastOpponentMove?: MoveFacts;
  motifs?: Motif[];
  opening?: { eco: string; name: string };
}

export function factsFor(fen: string, opts: FactsOptions = {}): PositionFacts {
  const c = load(fen);
  const turn = c.turn();
  const player = opts.player ?? turn;
  const mine = turn === player ? fen : flipTurn(fen);
  const sign = turn === player ? 1 : -1;
  const guardMap: Partial<Record<Square, Square[]>> = {};
  for (const row of c.board()) {
    for (const p of row) {
      if (!p || p.color !== player) continue;
      const g = guards(fen, p.square);
      if (g.length > 0) guardMap[p.square] = g;
    }
  }
  const facts: PositionFacts = {
    fen,
    player,
    turn,
    moveNumber: Number(fen.split(' ')[5]) || 1,
    inCheck: turn === player && c.inCheck(),
    myDanger: inDanger(fen, player),
    myChances: mine ? threats(mine) : [],
    guards: guardMap,
    alternatives: (opts.alternatives ?? []).map((a) => ({ uci: a.uci, san: sanOf(fen, a.uci), scoreCp: sign * a.scoreCp })),
    motifs: opts.motifs ?? [],
    material: { mine: materialPoints(c, player), theirs: materialPoints(c, opposite(player)) },
    phase: 'opening',
  };
  if (opts.best) {
    const { uci, scoreCp } = opts.best;
    facts.best = { uci, san: sanOf(fen, uci), scoreCp: sign * scoreCp, pv: opts.best.pv ?? [uci], depth: 12 };
  }
  if (opts.lastOpponentMove) facts.lastOpponentMove = opts.lastOpponentMove;
  if (opts.opening) facts.opening = opts.opening;
  return facts;
}

/** Facts with the real engine's `facts` profile: 3 lines, depth 12 (DESIGN.md 6.3). */
export async function factsWithEngine(
  engine: EngineWorker,
  fen: string,
  opts: Omit<FactsOptions, 'best' | 'alternatives'> = {},
): Promise<PositionFacts> {
  const r = await engine.search({ fen, multipv: 3, depth: 12, movetime: 700 }, { supersede: false });
  if (!r || r.lines.length === 0) throw new Error(`no engine lines for ${fen}`);
  const [best, ...rest] = r.lines;
  return factsFor(fen, {
    ...opts,
    best: { uci: best.uci, scoreCp: best.scoreCp, pv: best.pv },
    alternatives: rest.map((l) => ({ uci: l.uci, scoreCp: l.scoreCp })),
  });
}

/** The position after a move, for building "the opponent just moved" facts. */
export function after(fen: string, uci: string): string {
  const c = load(fen);
  if (!playUci(c, uci)) throw new Error(`illegal ${uci} in ${fen}`);
  return c.fen();
}

/** MoveFacts for an opponent move, with the purposes and squares a test wants to explain. */
export function moveFacts(fenBefore: string, uci: string, details: PurposeDetail[]): MoveFacts {
  const c = load(fenBefore);
  const m = playUci(c, uci);
  if (!m) throw new Error(`illegal ${uci} in ${fenBefore}`);
  const purposes: Purpose[] = details.map((d) => d.purpose);
  const out: MoveFacts = {
    san: m.san,
    uci,
    from: m.from,
    to: m.to,
    color: m.color,
    piece: m.piece,
    gaveCheck: c.inCheck(),
    castled: m.isKingsideCastle() || m.isQueensideCastle(),
    enPassant: m.isEnPassant(),
    purposes,
    details,
    gift: purposes.includes('gift'),
  };
  if (m.captured) out.captured = m.captured;
  if (m.promotion) out.promotion = m.promotion;
  return out;
}
