import { beforeEach, describe, expect, it } from 'vitest';
import type { Motif, PositionFacts, Square } from '../../src/chess/types';
import { parseIntent } from '../../src/coach/intents';
import { checkLine } from '../../src/coach/language';
import { NO_LINE, renderLine, resetLineState } from '../../src/coach/lines';
import { factIdOf, limitMarks, markOfFactId, planFor } from '../../src/coach/plans';
import type { PlanContext } from '../../src/coach/plans';
import type { CoachPlan, Mark, Mode } from '../../src/coach/types';
import { after, factsFor, moveFacts } from './helpers/factsFixture';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const E13 = 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4';
const U4 = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4';
const U1 = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';

beforeEach(() => resetLineState());

function ask(text: string, facts: PositionFacts, mode: Mode = 'kid', extra: Partial<PlanContext> = {}): { plan: CoachPlan; line: string } {
  const plan = planFor(parseIntent(text, mode), { facts, mode, oppName: 'Steady Badger', level: 3, ...extra });
  const line = plan.lineId === NO_LINE ? '' : renderLine(plan.lineId, mode, plan.slots);
  if (line) expect(checkLine(line, mode), line).toMatchObject({ ok: true });
  return { plan, line };
}

const types = (marks: Mark[], type: Mark['type']): Mark[] => marks.filter((m) => m.type === type);

describe('SAFE (DESIGN.md 7.5)', () => {
  it('E13: the selected knight on g5 is free: danger ring, attack arrow from d8, "in danger"', () => {
    const { plan, line } = ask('is my piece safe', factsFor(E13), 'kid', { selected: 'g5' });
    expect(plan.lineId).toBe('safe.free');
    expect(plan.marks).toEqual([
      { type: 'danger', square: 'g5' },
      { type: 'arrow-attack', from: 'd8', to: 'g5' },
    ]);
    expect(line).toContain('in danger');
    expect(line).toBe('Your knight is in danger. The queen can take it for free.');
  });

  it('E15: by voice, "is my night safe" gives the same marks with nothing selected', () => {
    const { plan } = ask('is my night safe', factsFor(E13));
    expect(plan.marks).toEqual([
      { type: 'danger', square: 'g5' },
      { type: 'arrow-attack', from: 'd8', to: 'g5' },
    ]);
  });

  it('names the square and the capture in Grown-Up Mode', () => {
    const { line } = ask('is my knight safe', factsFor(E13), 'grownup');
    expect(line).toBe('The knight on g5 is loose (undefended): Qxg5 wins it and nothing recaptures.');
  });

  it('bullied: danger ring, attack arrow from the cheaper piece, guard line', () => {
    const { plan, line } = ask('is my knight safe', factsFor('4k3/8/8/4p3/3N4/2P5/8/4K3 w - - 0 1'));
    expect(plan.lineId).toBe('safe.bullied');
    expect(plan.marks).toEqual([
      { type: 'danger', square: 'd4' },
      { type: 'arrow-attack', from: 'e5', to: 'd4' },
      { type: 'guard', from: 'c3', to: 'd4' },
    ]);
    expect(line).toBe('The pawn can take your knight. Your knight is worth more.');
  });

  it('outnumbered: danger ring, two attack arrows, the guard line', () => {
    const { plan, line } = ask('is my knight safe', factsFor('4k3/3n4/2n5/4N3/3P4/8/8/4K3 w - - 0 1'));
    expect(plan.lineId).toBe('safe.outnumbered');
    expect(types(plan.marks, 'danger')).toEqual([{ type: 'danger', square: 'e5' }]);
    expect(types(plan.marks, 'arrow-attack').map((m) => m.from).sort()).toEqual(['c6', 'd7']);
    expect(types(plan.marks, 'guard')).toEqual([{ type: 'guard', from: 'd4', to: 'e5' }]);
    expect(line).toBe('More pieces attack your knight than protect it.');
  });

  it('attacked but safe: attack arrow and guard line, no danger ring', () => {
    const { plan, line } = ask('is my knight safe', factsFor('4k3/1b6/8/8/8/5N2/6P1/4K3 w - - 0 1'));
    expect(plan.lineId).toBe('safe.guarded');
    expect(plan.marks).toEqual([
      { type: 'arrow-attack', from: 'b7', to: 'f3' },
      { type: 'guard', from: 'g2', to: 'f3' },
    ]);
    expect(line).toBe('The bishop looks at your knight. Your pawn protects it, so it is safe.');
  });

  it('not attacked: a shimmer passes over the piece', () => {
    const { plan, line } = ask('is my knight safe', factsFor(START));
    expect(plan.lineId).toBe('safe.clear');
    expect(plan.marks).toEqual([{ type: 'shimmer', square: 'b1' }]);
    expect(line).toBe('Nothing can take your knight. It is safe.');
  });

  it('prefers the just-moved piece when nothing is named or selected', () => {
    const { plan } = ask('is my piece safe', factsFor(E13), 'kid', { lastMovedSquare: 'g5' });
    expect(plan.lineId).toBe('safe.free');
  });

  it('no piece chosen, one in danger: a danger ring', () => {
    const { plan, line } = ask('is my piece safe', factsFor(E13));
    expect(plan.lineId).toBe('safe.all.one');
    expect(plan.marks).toEqual([{ type: 'danger', square: 'g5' }]);
    expect(line).toBe('Look here. Your knight is in danger.');
  });

  it('no piece chosen, several in danger: rings on the most valuable, the count in words', () => {
    const { plan, line } = ask('is anything in danger', factsFor('4k3/8/8/8/8/2n5/8/1R1QK3 w - - 0 1'));
    expect(plan.lineId).toBe('safe.all.many');
    expect(types(plan.marks, 'danger').map((m) => m.square)).toEqual(['d1', 'b1']);
    expect(line).toBe('Two of your pieces are in danger. Can you see them?');
  });

  it('no piece chosen, none in danger: the shimmer passes over all his pieces', () => {
    const { plan } = ask('is my piece safe', factsFor(START));
    expect(plan.lineId).toBe('safe.all.none');
    expect(plan.marks).toHaveLength(1);
    expect(plan.marks[0].type).toBe('shimmer');
    expect(plan.marks[0].squares).toHaveLength(16);
  });

  it('in check: the check glow and "help him first"', () => {
    const { plan, line } = ask('is my queen safe', factsFor('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1'));
    expect(plan.lineId).toBe('safe.check');
    expect(plan.marks).toEqual([{ type: 'check', square: 'e1' }]);
    expect(line).toBe('Your king is in check. Help him first.');
  });

  it('hands the language model fact ids that turn back into the same marks', () => {
    const { plan } = ask('is my piece safe', factsFor(E13), 'kid', { selected: 'g5' });
    expect(plan.factIds).toEqual(expect.arrayContaining(['danger:g5', 'arrow-attack:d8-g5']));
    for (const mark of plan.marks) expect(markOfFactId(factIdOf(mark))).toEqual(mark);
  });
});

describe('TAKE', () => {
  it('E14: press 1 asks with no marks; press 2 shows the target ring on e4 and the arrow from c3', () => {
    const facts = factsFor(U4);
    const first = ask('what can i take', facts, 'kid', { pressCount: 1 });
    expect(first.plan).toMatchObject({ lineId: 'take.ask', marks: [], ask: true, followUp: 'show-me' });
    expect(first.line).toBe('Steady Badger left a piece open. Can you find it?');
    const second = ask('what can i take', facts, 'kid', { pressCount: 2 });
    expect(second.plan.marks).toEqual([
      { type: 'target', square: 'e4' },
      { type: 'arrow-idea', from: 'c3', to: 'e4' },
    ]);
    expect(second.line).toBe('Your knight can take the knight for free.');
  });

  it('uses the opponent side name at level 5 as well', () => {
    expect(ask('what can i take', factsFor(U4), 'kid', { level: 5, oppName: 'Black' }).line).toBe(
      'Black left a piece open. Can you find it?',
    );
  });

  it('names the capture in Grown-Up Mode', () => {
    expect(ask('what can i capture', factsFor(U4), 'grownup', { pressCount: 2 }).line).toBe('Nxe4 wins the knight.');
  });

  it('only an even trade: idea arrow on it', () => {
    const { plan, line } = ask('what can i take', factsFor('4k3/8/3p4/4n3/8/5N2/8/4K3 w - - 0 1'));
    expect(plan.lineId).toBe('take.trade');
    expect(plan.marks).toEqual([{ type: 'arrow-idea', from: 'f3', to: 'e5' }]);
    expect(line).toBe('You can take the knight, but Steady Badger takes back. A fair trade.');
  });

  it('nothing to take', () => {
    const { plan, line } = ask('what can i take', factsFor(START));
    expect(plan).toMatchObject({ lineId: 'take.none', marks: [] });
    expect(line).toBe('Nothing is free right now. Every piece is protected.');
  });
});

describe('WHY', () => {
  // 1.e4 e5 2.Nf3, and the opponent answered 2...Nc6, guarding e5.
  const before = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
  const guarded = moveFacts(before, 'b8c6', [
    { purpose: 'guards-piece', piece: 'n', from: 'c6', to: 'e5', guardSquare: 'e5', guardPiece: 'p' },
    { purpose: 'developed', piece: 'n' },
  ]);

  it('draws a guard line for guards-piece and names the opponent', () => {
    const facts = factsFor(after(before, 'b8c6'), { lastOpponentMove: guarded });
    expect(facts.fen).toBe(U1);
    const { plan, line } = ask('why did he do that', facts);
    expect(plan.lineId).toBe('why.guards-piece');
    expect(plan.marks).toEqual([{ type: 'guard', from: 'c6', to: 'e5' }]);
    expect(line).toBe('Steady Badger is protecting the pawn.');
  });

  it('names White or Black at level 5 too', () => {
    const facts = factsFor(U1, { lastOpponentMove: guarded });
    expect(ask('why', facts, 'kid', { level: 5, oppName: 'Black' }).line).toBe('Black is protecting the pawn.');
  });

  it('draws an attack arrow for attacks-free-piece', () => {
    const fen0 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const mv = moveFacts(fen0, 'g8f6', [
      { purpose: 'attacks-free-piece', piece: 'n', from: 'f6', to: 'e4', victimSquare: 'e4', victimPiece: 'p' },
    ]);
    const { plan, line } = ask('why did he go there', factsFor(after(fen0, 'g8f6'), { lastOpponentMove: mv }));
    expect(plan.marks).toEqual([{ type: 'arrow-attack', from: 'f6', to: 'e4' }]);
    expect(line).toBe('The knight wants your pawn. Is your pawn protected?');
    expect(ask('why that move', factsFor(after(fen0, 'g8f6'), { lastOpponentMove: mv }), 'grownup').line).toBe(
      'Nf6 attacks your undefended pawn on e4.',
    );
  });

  it('puts a target ring on a gift, and is honest about it', () => {
    // 1.e4 e5 2.Nf3, and the opponent leaves its bishop on a3, where the b2 pawn takes it for free
    const fen0 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
    const mv = moveFacts(fen0, 'f8a3', [{ purpose: 'gift', piece: 'b', victimSquare: 'a3', victimPiece: 'b' }]);
    const facts = factsFor(after(fen0, 'f8a3'), { lastOpponentMove: mv });
    expect(facts.myChances[0]).toMatchObject({ from: 'b2', victimSquare: 'a3', gain: 3 });
    const { plan, line } = ask('why', facts);
    expect(plan.marks).toEqual([{ type: 'target', square: 'a3' }]);
    expect(line).toBe('I think Steady Badger was not looking. Did Steady Badger leave something open?');
  });

  it('shows the check for gave-check', () => {
    const fen0 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/3P4/PPP2PPP/RNBQKBNR b KQkq - 0 2';
    const mv = moveFacts(fen0, 'f8b4', [{ purpose: 'gave-check', piece: 'b' }]);
    const { plan, line } = ask('why', factsFor(after(fen0, 'f8b4'), { lastOpponentMove: mv }));
    expect(plan.marks).toEqual([
      { type: 'check', square: 'e1' },
      { type: 'arrow-attack', from: 'b4', to: 'e1' },
    ]);
    expect(line).toBe('Steady Badger gave check. Your king has to answer.');
  });

  it('before the opponent has moved', () => {
    expect(ask('why', factsFor(START)).line).toBe('Steady Badger has not moved yet.');
  });
});

describe('WINNING', () => {
  it('Kid Mode counts piece points: ahead or behind by 2 or more', () => {
    expect(ask('am i winning', factsFor('4k3/8/8/8/8/8/2QR4/4K3 w - - 0 1')).line).toBe('You have more pieces. Keep them safe.');
    expect(ask('am i winning', factsFor('3qk3/8/8/8/8/8/8/4K3 w - - 0 1')).line).toBe(
      'Steady Badger has more pieces right now. You can catch up.',
    );
    expect(ask('am i winning', factsFor('4k3/7p/8/8/8/8/8/4K3 w - - 0 1')).line).toBe('It is even.');
  });

  it('Grown-Up Mode puts the engine score in words, with the number', () => {
    const facts = factsFor(U4, { best: { uci: 'c3e4', scoreCp: 230 } });
    expect(ask('am i winning', facts, 'grownup').line).toBe('You are ahead: +2.3 (clearly better).');
    const even = factsFor(START, { best: { uci: 'e2e4', scoreCp: 30 } });
    expect(ask('who is better', even, 'grownup').line).toBe('About equal: +0.3.');
  });
});

describe('EXPLAIN', () => {
  it('uses the secret demo line for the secret topics', () => {
    expect(ask('what is castling', factsFor(START)).line).toBe('The king goes two steps. The rook jumps over him.');
    expect(ask('what is a pin', factsFor(START)).line).toBe('This piece cannot move. It is shielding the king.');
    expect(ask('what does on passant mean', factsFor(START)).line).toBe('The pawn ran past. You can catch it, but only right now.');
  });

  it('has a fixed line for pieces and for check, checkmate and stalemate', () => {
    expect(ask('how does the horsey move', factsFor(START)).line).toBe('The knight moves like this.');
    expect(ask('what is check', factsFor(START)).line).toBe('Check means the king is attacked. He must get safe.');
    expect(ask('what is stalemate', factsFor(START)).line).toBe('Stalemate means no move is left, and the king is not attacked.');
  });
});

describe('Grown-Up BEST, THREAT and POSITION', () => {
  it('BEST gives the idea arrow, the score in pawns and the first three moves', () => {
    const facts = factsFor(U4, { best: { uci: 'c3e4', scoreCp: 367, pv: ['c3e4', 'd7d5', 'e4g3'] }, alternatives: [{ uci: 'd1e2', scoreCp: 14 }] });
    const { plan, line } = ask('best move', facts, 'grownup');
    expect(plan.marks).toEqual([{ type: 'arrow-idea', from: 'c3', to: 'e4' }]);
    expect(line).toBe('Best is Nxe4 (+3.7). Line: 4.Nxe4 d5 5.Ng3.');
  });

  it('BEST names a confirmed tactic, with a gloss the first time', () => {
    // U8: Nc7+ forks the king and the rook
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
    expect(ask('best move', facts, 'grownup').line).toBe(
      'Best is Nc7+ (+4.8), a fork (one piece attacks two at once). Line: 1.Nc7+ Kd7 2.Nxa8.',
    );
    expect(ask('best move', facts, 'grownup').line).toBe('Best is Nc7+ (+4.8), a fork. Line: 1.Nc7+ Kd7 2.Nxa8.');
  });

  it('BEST without the engine falls back to rule facts', () => {
    const { plan, line } = ask('best move', factsFor(U4), 'grownup');
    expect(plan.marks).toEqual([{ type: 'arrow-idea', from: 'c3', to: 'e4' }]);
    expect(line).toBe('By counting material alone, Nxe4 looks best. The engine is not ready.');
  });

  it('THREAT names the capture the opponent has', () => {
    const { plan, line } = ask('what is the threat', factsFor(E13), 'grownup');
    expect(plan.marks).toEqual([
      { type: 'arrow-attack', from: 'd8', to: 'g5' },
      { type: 'danger', square: 'g5' },
    ]);
    expect(line).toBe('The threat is Qxg5, winning the knight on g5.');
  });

  it('THREAT finds a mate threat first', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR w KQkq - 0 3';
    const { plan, line } = ask('what is the threat', factsFor(fen), 'grownup');
    expect(line).toBe('The threat is Qh4#, which is mate.');
    expect(plan.marks).toContainEqual({ type: 'arrow-attack', from: 'd8', to: 'h4' });
  });

  it('THREAT with nothing threatened', () => {
    expect(ask('what is the threat', factsFor(START), 'grownup').line).toBe('No direct threat: nothing of yours can be won right now.');
  });

  it('POSITION sums up in at most four sentences, from the facts', () => {
    const italian = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    const facts = factsFor(italian, { best: { uci: 'c2c3', scoreCp: 60 }, opening: { eco: 'C50', name: 'Italian Game' } });
    const { plan, line } = ask('explain the position', facts, 'grownup');
    expect(plan.lineId).toBe('position.summary');
    expect(line).toBe('This is the Italian Game. You are slightly better (+0.6). Best is c3.');
    expect(plan.marks).toEqual([{ type: 'arrow-idea', from: 'c2', to: 'c3' }]);
  });
});

describe('other intents and mark limits', () => {
  it('OTHER offline says it can help with these; actions have no line', () => {
    expect(ask('do owls like pizza', factsFor(START)).plan.lineId).toBe('ask.other');
    expect(planFor(parseIntent('take it back', 'kid'), { facts: factsFor(START), mode: 'kid', oppName: 'Sleepy Cub', level: 1 })).toEqual({
      marks: [],
      lineId: NO_LINE,
      slots: {},
    });
  });

  it('keeps at most 3 danger rings, 2 arrows, 4 guard lines and 8 dots', () => {
    const squares: Square[] = ['a1', 'b1', 'c1', 'd1', 'e1', 'f1', 'g1', 'h1', 'a2', 'b2'];
    const marks: Mark[] = [
      ...squares.slice(0, 5).map((s): Mark => ({ type: 'danger', square: s })),
      { type: 'arrow-idea', from: 'a1', to: 'a2' },
      { type: 'arrow-attack', from: 'b1', to: 'b2' },
      { type: 'arrow-attack', from: 'c1', to: 'c2' },
      ...squares.slice(0, 6).map((s): Mark => ({ type: 'guard', from: s, to: 'h8' })),
      ...squares.map((s): Mark => ({ type: 'safe', square: s })),
      { type: 'danger', square: 'a1' },
    ];
    const kept = limitMarks(marks);
    expect(types(kept, 'danger')).toHaveLength(3);
    expect(kept.filter((m) => m.type === 'arrow-idea' || m.type === 'arrow-attack')).toHaveLength(2);
    expect(types(kept, 'guard')).toHaveLength(4);
    expect(types(kept, 'safe')).toHaveLength(8);
  });
});
