import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inDanger } from '../../src/chess/exchange';
import { load, playUci } from '../../src/chess/rules';
import type { Motif, PositionFacts } from '../../src/chess/types';
import { nextHint } from '../../src/coach/hintLadder';
import type { HintContext, HintState } from '../../src/coach/hintLadder';
import { checkLine } from '../../src/coach/language';
import { NO_LINE, renderLine, resetLineState } from '../../src/coach/lines';
import type { CoachPlan, Mode } from '../../src/coach/types';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import { factsFor, factsWithEngine } from './helpers/factsFixture';
import { nodeEngine } from './helpers/nodeEngine';

const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const U4 = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4';
const E13 = 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4';
const MATE_IN_ONE = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
const IN_CHECK = '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1';
const CTX: HintContext = { oppName: 'Steady Badger', level: 3 };

let engine: EngineWorker;
beforeAll(async () => {
  engine = await nodeEngine('analyst', 32);
});
afterAll(() => engine.dispose());
beforeEach(() => resetLineState());

interface Press {
  plan: CoachPlan;
  state: HintState;
  line: string;
}

/** Presses "Give me a hint" n times on one position; every line must be within its mode's limits. */
function press(facts: PositionFacts, mode: Mode, n: number, ctx: HintContext = CTX, start?: HintState): Press[] {
  const out: Press[] = [];
  let state = start;
  for (let i = 0; i < n; i++) {
    const r = nextHint(state, facts, mode, ctx);
    state = r.state;
    const line = r.plan.lineId === NO_LINE ? '' : renderLine(r.plan.lineId, mode, r.plan.slots);
    if (line) expect(checkLine(line, mode), line).toMatchObject({ ok: true });
    out.push({ plan: r.plan, state: r.state, line });
  }
  return out;
}

function isLegal(fen: string, from: string, to: string): boolean {
  return load(fen)
    .moves({ verbose: true })
    .some((m) => m.from === from && m.to === to);
}

describe('hint ladder, Kid Mode (DESIGN.md 7.6)', () => {
  it('E12: U6, press 1 is a line with no marks, press 3 an idea arrow on a legal move (castling)', async () => {
    const facts = await factsWithEngine(engine, U6);
    const [p1, p2, p3, p4] = press(facts, 'kid', 4);
    expect(p1.line).not.toBe('');
    expect(p1.plan.marks).toEqual([]);
    expect(p1.plan).toMatchObject({ ask: true, followUp: 'show-me' });
    expect(p1.line).toBe('Which piece has not moved yet?');
    expect(p2.plan.marks).toEqual([{ type: 'focus', square: 'e1' }]);
    expect(p2.plan.lineId).toBe(NO_LINE);
    const arrow = p3.plan.marks.find((m) => m.type === 'arrow-idea');
    expect(arrow).toEqual({ type: 'arrow-idea', from: 'e1', to: 'g1' });
    expect(isLegal(U6, arrow!.from!, arrow!.to!)).toBe(true);
    expect(p3.line).toBe('Castle. Your king hides behind the pawns.');
    // pressing again repeats step 3
    expect(p4.plan.marks).toEqual(p3.plan.marks);
    expect(p4.state.step).toBe(3);
  });

  it('a new position starts a new ladder', async () => {
    const u6 = await factsWithEngine(engine, U6);
    const [, second] = press(u6, 'kid', 2);
    const u4 = await factsWithEngine(engine, U4);
    const [next] = press(u4, 'kid', 1, CTX, second.state);
    expect(next.state.step).toBe(1);
    expect(next.plan.marks).toEqual([]);
  });

  it('mate in one comes first', async () => {
    const [p1, p2, p3] = press(await factsWithEngine(engine, MATE_IN_ONE), 'kid', 3);
    expect(p1.line).toBe('You can win right now. Look at the other king.');
    expect(p2.plan.marks).toEqual([{ type: 'focus', square: 'a1' }]);
    expect(p3.plan.marks).toEqual([{ type: 'arrow-idea', from: 'a1', to: 'a8' }]);
    expect(p3.line).toBe('This is checkmate.');
  });

  it('in check, the hint gets the king out of check', async () => {
    const [p1, , p3] = press(await factsWithEngine(engine, IN_CHECK), 'kid', 3);
    expect(p1.line).toBe('Your king is in check. Where can he go?');
    expect(p3.plan.marks).toEqual([{ type: 'arrow-idea', from: 'e1', to: 'e2' }]);
    expect(p3.line).toBe('This gets your king out of check.');
  });

  it('a free piece: the target ring, then the capture', async () => {
    const [p1, p2, p3] = press(await factsWithEngine(engine, U4), 'kid', 3);
    expect(p1.line).toBe('Steady Badger left a piece open. Can you find it?');
    expect(p2.plan.marks).toEqual([{ type: 'target', square: 'e4' }]);
    expect(p3.plan.marks).toEqual([{ type: 'arrow-idea', from: 'c3', to: 'e4' }]);
    expect(p3.line).toBe('Your knight can take it.');
  });

  it('a piece in danger: the danger ring with hint.save.2, then a move that saves it', async () => {
    const facts = await factsWithEngine(engine, E13);
    const [p1, p2, p3] = press(facts, 'kid', 3);
    expect(p1.line).toBe('One of your pieces is in danger. Can you find it?');
    expect(p2.plan.marks).toEqual([{ type: 'danger', square: 'g5' }]);
    expect(p2.line).toBe('This one. How can you keep it safe?');
    expect(p3.plan.lineId).toMatch(/^hint\.save\.3\.(move|guard|capture)$/);
    const arrow = p3.plan.marks.find((m) => m.type === 'arrow-idea')!;
    const c = load(E13);
    expect(playUci(c, `${arrow.from}${arrow.to}`)).not.toBeNull();
    const knightNow = arrow.from === 'g5' ? arrow.to : 'g5';
    expect(inDanger(c.fen(), 'w').filter((t) => t.victimSquare === knightNow && t.gain >= 2)).toEqual([]);
    if (p3.plan.lineId === 'hint.save.3.guard') {
      // the guard line shows the piece that protects the knight once the move is made
      expect(p3.plan.marks).toContainEqual(expect.objectContaining({ type: 'guard', to: 'g5' }));
    }
  });

  it('the plain move in the opening is a developing move or a centre pawn', async () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const facts = await factsWithEngine(engine, start);
    const [p1, , p3] = press(facts, 'kid', 3);
    const arrow = p3.plan.marks[0];
    expect(isLegal(start, arrow.from!, arrow.to!)).toBe(true);
    const develops = facts.alternatives.some((l) => /^N/.test(l.san)) || /^N/.test(facts.best!.san);
    if (develops) {
      expect(p1.line).toBe('Which piece has not moved yet?');
      expect(p3.line).toBe('Bring your knight out. It can do more from there.');
    } else {
      expect(p3.line).toBe('This pawn takes space in the middle.');
    }
  });

  it('works on rule facts alone when the engine is down', () => {
    const [, , p3] = press(factsFor(U4), 'kid', 3);
    expect(p3.plan.marks).toEqual([{ type: 'arrow-idea', from: 'c3', to: 'e4' }]);
  });

  it('a face-down medallion starts the ladder for its tactic', () => {
    const fork: Motif = {
      kind: 'fork',
      status: 'available',
      by: 'w',
      move: { from: 'b5', to: 'c7', san: 'Nc7+', uci: 'b5c7' },
      square: 'c7',
      targets: ['a8', 'e8'],
      confirmed: true,
    };
    const facts = factsFor('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', { motifs: [fork] });
    const [p1, p2, p3] = press(facts, 'kid', 3, { ...CTX, secret: 'fork' });
    expect(p1.line).toBe('One of your pieces can attack two things at once.');
    expect(p2.plan.marks).toEqual([{ type: 'focus', square: 'b5' }]);
    expect(p3.plan.marks).toEqual([{ type: 'arrow-idea', from: 'b5', to: 'c7' }]);
    expect(p3.line).toBe('One piece attacks two things. They cannot both get away.');
  });

  it('has nothing to say when it is not the player\'s turn', () => {
    const facts = factsFor(U4, { player: 'b' });
    const [p1] = press(facts, 'kid', 1);
    expect(p1.plan).toMatchObject({ marks: [], lineId: NO_LINE });
  });
});

describe('hint, Grown-Up Mode: the move in one press', () => {
  it('gives the idea arrow, three moves of the line and the score', async () => {
    const [p1, p2] = press(await factsWithEngine(engine, U4), 'grownup', 2);
    expect(p1.plan.marks).toEqual([{ type: 'arrow-idea', from: 'c3', to: 'e4' }]);
    expect(p1.line).toMatch(/^Nxe4 wins the knight\. Line: 4\.Nxe4 \S+ 5\.\S+ \(\+\d\.\d\)\.$/);
    expect(p1.state.step).toBe(3);
    expect(p2.plan.marks).toEqual(p1.plan.marks);
  });

  it('gives the engine\'s best move, not the plain one', async () => {
    const facts = await factsWithEngine(engine, U6);
    const [p1] = press(facts, 'grownup', 1);
    expect(p1.plan.marks[0]).toMatchObject({ type: 'arrow-idea', from: facts.best!.uci.slice(0, 2), to: facts.best!.uci.slice(2, 4) });
    expect(p1.line).toMatch(/^Best is \S+ \([+-]?\d\.\d\)\. Line: 4\./);
  });

  it('names a confirmed tactic with its gloss', () => {
    const fork: Motif = {
      kind: 'fork',
      status: 'available',
      by: 'w',
      move: { from: 'b5', to: 'c7', san: 'Nc7+', uci: 'b5c7' },
      square: 'c7',
      targets: ['a8', 'e8'],
      confirmed: true,
    };
    const facts = factsFor('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', {
      best: { uci: 'b5c7', scoreCp: 480, pv: ['b5c7', 'e8d7', 'c7a8'] },
      motifs: [fork],
    });
    const [p1] = press(facts, 'grownup', 1);
    expect(p1.line).toBe('Nc7+ is a fork (one piece attacks two at once). Line: 1.Nc7+ Kd7 2.Nxa8 (+4.8).');
  });

  it('says mate plainly', async () => {
    const [p1] = press(await factsWithEngine(engine, MATE_IN_ONE), 'grownup', 1);
    expect(p1.line).toBe('Ra8# is mate.');
  });
});
