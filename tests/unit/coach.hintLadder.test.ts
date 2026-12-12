import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inDanger } from '../../src/chess/exchange';
import { load, playUci } from '../../src/chess/rules';
import type { Motif, PositionFacts } from '../../src/chess/types';
import { nextHint } from '../../src/coach/hintLadder';
import type { HintContext, HintState } from '../../src/coach/hintLadder';
import { checkLine } from '../../src/coach/language';
import { resetLineState } from '../../src/coach/lines';
import type { CoachPlan, Mode } from '../../src/coach/types';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import { factsFor, factsWithEngine } from './helpers/factsFixture';
import { nodeEngine } from './helpers/nodeEngine';

const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const U4 = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4';
const E13 = 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4';
const MATE_IN_ONE = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
const IN_CHECK = '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1';
const EARLY_QUEEN = 'rnb1kbnr/pppp1ppp/8/4p2q/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 3';
const CTX: HintContext = { oppName: 'Black', level: 1 };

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

/** Presses "What do I do now?" n times on one position; every line must pass kid/grownup language checks. */
function press(facts: PositionFacts, mode: Mode, n: number, ctx: HintContext = CTX, start?: HintState): Press[] {
  const out: Press[] = [];
  let state = start;
  for (let i = 0; i < n; i++) {
    const r = nextHint(state, facts, mode, ctx);
    state = r.state;
    const line = r.plan.directText ?? '';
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

describe('What do I do now? (1-tap concept teaching, Kid Mode)', () => {
  it('shows a suggested move, concept chip, and real chess explanation on the very first tap', async () => {
    const facts = await factsWithEngine(engine, U6);
    const [p1, p2] = press(facts, 'kid', 2);
    const primary = p1.plan.marks.find((m) => m.type === 'arrow-idea' && !m.faint);
    expect(primary).toBeDefined();
    expect(isLegal(U6, primary!.from!, primary!.to!)).toBe(true);
    expect(p1.plan.concept?.chip).toBeTruthy();
    expect(p1.line.length).toBeGreaterThan(10);
    // If a second distinct idea exists, pressing again cycles to it
    if (p1.state.ideas.length > 1) {
      expect(p1.plan.followUp).toBe('another-idea');
      const altPrimary = p2.plan.marks.find((m) => m.type === 'arrow-idea' && !m.faint);
      expect(altPrimary).toBeDefined();
      expect(`${altPrimary!.from}${altPrimary!.to}`).not.toBe(`${primary!.from}${primary!.to}`);
    }
  });

  it('resets ideas cleanly on a new position', async () => {
    const u6 = await factsWithEngine(engine, U6);
    const [first] = press(u6, 'kid', 1);
    const u4 = await factsWithEngine(engine, U4);
    const [next] = press(u4, 'kid', 1, CTX, first.state);
    expect(next.state.index).toBe(0);
    expect(next.plan.marks.some((m) => m.type === 'arrow-idea' && m.from === 'c3' && m.to === 'e4')).toBe(true);
  });

  it('mate in one shows Checkmate chip and winning arrow immediately', async () => {
    const [p1] = press(await factsWithEngine(engine, MATE_IN_ONE), 'kid', 1);
    expect(p1.plan.concept?.chip).toBe('Checkmate');
    expect(p1.plan.marks.find((m) => m.type === 'arrow-idea' && !m.faint)).toEqual({ type: 'arrow-idea', from: 'a1', to: 'a8' });
    expect(p1.line.toLowerCase()).toContain('checkmate');
  });

  it('in check, suggests getting out of check immediately', async () => {
    const [p1] = press(await factsWithEngine(engine, IN_CHECK), 'kid', 1);
    expect(p1.plan.concept?.chip).toBe('Escape check');
    expect(p1.plan.marks.find((m) => m.type === 'arrow-idea' && !m.faint)).toEqual({ type: 'arrow-idea', from: 'e1', to: 'e2' });
  });

  it('spots a free piece immediately with Win chip and target ring', async () => {
    const [p1] = press(await factsWithEngine(engine, U4), 'kid', 1);
    expect(p1.plan.concept?.chip).toContain('Win');
    expect(p1.plan.marks).toContainEqual({ type: 'arrow-idea', from: 'c3', to: 'e4' });
    expect(p1.plan.marks).toContainEqual({ type: 'target', square: 'e4' });
  });

  it('when a piece is in danger, suggests a move that saves or defends it', async () => {
    const facts = await factsWithEngine(engine, E13);
    const [p1] = press(facts, 'kid', 1);
    const arrow = p1.plan.marks.find((m) => m.type === 'arrow-idea' && !m.faint)!;
    const c = load(E13);
    expect(playUci(c, `${arrow.from}${arrow.to}`)).not.toBeNull();
    const knightNow = arrow.from === 'g5' ? arrow.to : 'g5';
    expect(inDanger(c.fen(), 'w').filter((t) => t.victimSquare === knightNow && t.gain >= 2)).toEqual([]);
  });

  it('recognizes developing / chasing an early queen in the opening', async () => {
    const facts = await factsWithEngine(engine, EARLY_QUEEN);
    const [p1] = press(facts, 'kid', 1);
    expect(p1.plan.concept?.chip).toBeTruthy();
    expect(p1.line).not.toContain('better square');
  });

  it('names real chess openings when suggesting opening moves (e.g. Italian Game / Ruy Lopez)', () => {
    const beforeItalian = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const facts = factsFor(beforeItalian, {
      best: { uci: 'f1c4', san: 'Bc4', scoreCp: 35, pv: ['f1c4', 'f8c5'], depth: 12 },
      alternatives: [{ uci: 'f1b5', san: 'Bb5', scoreCp: 30 }],
    });
    const [p1, p2] = press(facts, 'kid', 2);
    expect(p1.plan.concept?.chip).toBe('Italian Game');
    expect(p1.line).toContain('Italian Game');
    expect(p2.plan.concept?.chip).toBe('Ruy Lopez');
    expect(p2.line).toContain('Ruy Lopez');
  });

  it('works on rule facts alone when the engine is down', () => {
    const [p1] = press(factsFor(U4), 'kid', 1);
    expect(p1.plan.marks).toContainEqual({ type: 'arrow-idea', from: 'c3', to: 'e4' });
  });

  it('a face-down medallion highlights that tactic directly', () => {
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
    const [p1] = press(facts, 'kid', 1, { ...CTX, secret: 'fork' });
    expect(p1.plan.concept?.chip).toBe('Fork');
    expect(p1.plan.marks).toContainEqual({ type: 'arrow-idea', from: 'b5', to: 'c7' });
    expect(p1.line.toLowerCase()).toContain('fork');
  });
});

describe('What do I do now?, Grown-Up Mode', () => {
  it('gives the idea arrow, notation, concept chip, and continuation line', async () => {
    const facts = await factsWithEngine(engine, U6);
    const [p1] = press(facts, 'grownup', 1);
    const arrow = p1.plan.marks.find((m) => m.type === 'arrow-idea' && !m.faint);
    expect(arrow).toBeDefined();
    expect(isLegal(U6, arrow!.from!, arrow!.to!)).toBe(true);
    expect(p1.plan.concept?.chip).toBeTruthy();
    expect(p1.line).toMatch(/Line:/);
  });

  it('names checkmate cleanly in Grown-Up Mode', async () => {
    const [p1] = press(await factsWithEngine(engine, MATE_IN_ONE), 'grownup', 1);
    expect(p1.line).toContain('Ra8# is checkmate.');
  });
});
