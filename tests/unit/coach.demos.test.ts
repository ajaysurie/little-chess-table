import { describe, expect, it } from 'vitest';
import { load } from '../../src/chess/rules';
import type { SecretKind } from '../../src/chess/types';
import { demoScript, explainDemo, sequenceDemo, threatDemo } from '../../src/coach/demos';
import type { DemoScript } from '../../src/coach/demos';
import { checkLine } from '../../src/coach/language';
import { renderLine } from '../../src/coach/lines';
import type { Mark } from '../../src/coach/types';

const U5 = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const U7 = '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1';
const U8 = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
const U9 = '4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1';
const U10 = '4k3/8/8/8/4N3/8/8/4RK2 w - - 0 1';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const allMarks = (d: DemoScript): Mark[] => d.steps.flatMap((s) => s.marks);
const ghosts = (d: DemoScript): Mark[] => allMarks(d).filter((m) => m.type === 'ghost');
const hasMark = (d: DemoScript, mark: Mark): boolean => allMarks(d).some((m) => JSON.stringify(m) === JSON.stringify(mark));

function expectWellFormed(d: DemoScript | null): DemoScript {
  expect(d).not.toBeNull();
  const demo = d!;
  expect(demo.durationMs).toBeGreaterThanOrEqual(3000);
  expect(demo.durationMs).toBeLessThanOrEqual(5000);
  const times = demo.steps.map((s) => s.atMs);
  expect(times[0]).toBe(0);
  expect([...times].sort((a, b) => a - b)).toEqual(times);
  expect(Math.max(...times)).toBeLessThan(demo.durationMs);
  expect(demo.steps[0].dim).toBe(true);
  expect(demo.steps.at(-1)).toMatchObject({ dim: false, marks: [] });
  for (const step of demo.steps) {
    // never more than two arrows on the board at once (DESIGN.md 3.6)
    expect(step.marks.filter((m) => m.type === 'arrow-attack' || m.type === 'arrow-idea').length).toBeLessThanOrEqual(2);
  }
  const line = renderLine(demo.lineId, 'kid', demo.slots);
  expect(checkLine(line, 'kid')).toMatchObject({ ok: true });
  return demo;
}

describe('secret demos (DESIGN.md 8.3)', () => {
  it('castling: the ghost king slides two squares, then the ghost rook jumps over him', () => {
    const d = expectWellFormed(demoScript('castling', U6, 'e1g1'));
    expect(d.lineId).toBe('demo.castling');
    const kingStep = d.steps.findIndex((s) => s.marks.some((m) => m.type === 'ghost' && m.piece === 'wk' && m.from === 'e1' && m.square === 'g1'));
    const rookStep = d.steps.findIndex((s) => s.marks.some((m) => m.type === 'ghost' && m.piece === 'wr' && m.from === 'h1' && m.square === 'f1'));
    expect(kingStep).toBeGreaterThan(0);
    expect(rookStep).toBeGreaterThan(kingStep);
    expect(hasMark(d, { type: 'step', n: 1, square: 'g1' })).toBe(true);
    expect(hasMark(d, { type: 'step', n: 2, square: 'f1' })).toBe(true);
  });

  it('en passant: the two-step replays as a trail, the skipped square glows, the ghost pawn takes and the passed pawn fades', () => {
    const d = expectWellFormed(demoScript('enPassant', U5, 'e5d6'));
    expect(d.lineId).toBe('demo.enPassant');
    const [first, second] = d.steps;
    expect(first.marks).toContainEqual({ type: 'trail', from: 'd7', to: 'd5' });
    expect(first.marks).toContainEqual({ type: 'target', square: 'd6' });
    expect(first.marks).toContainEqual({ type: 'ghost', piece: 'bp', square: 'd5', from: 'd7' });
    expect(second.marks).toContainEqual({ type: 'ghost', piece: 'wp', square: 'd6', from: 'e5' });
    expect(second.hide).toEqual(['d5']);
  });

  it('promotion: the ghost pawn reaches the last rank and becomes a queen, then the other three in turn', () => {
    const d = expectWellFormed(demoScript('promotion', U7, 'e7e8'));
    expect(d.uci).toBe('e7e8q');
    expect(d.steps[0].marks).toContainEqual({ type: 'ghost', piece: 'wp', square: 'e8', from: 'e7' });
    const shapes = ghosts(d)
      .filter((m) => m.square === 'e8' && !m.from)
      .map((m) => m.piece);
    expect(shapes).toEqual(['wq', 'wr', 'wb', 'wn']);
  });

  it('fork: attack arrows from the forking piece to each target, one after the other', () => {
    const d = expectWellFormed(demoScript('fork', U8, 'b5c7'));
    expect(d.steps[0].marks).toContainEqual({ type: 'ghost', piece: 'wn', square: 'c7', from: 'b5' });
    const arrowsAt = d.steps.map((s) => s.marks.filter((m) => m.type === 'arrow-attack').map((m) => m.to));
    expect(arrowsAt).toContainEqual(['e8']);
    expect(arrowsAt).toContainEqual(['e8', 'a8']);
    expect(arrowsAt.findIndex((a) => a.length === 1)).toBeLessThan(arrowsAt.findIndex((a) => a.length === 2));
    for (const m of allMarks(d).filter((x) => x.type === 'arrow-attack')) expect(m.from).toBe('c7');
    // the king is one of the targets, so the check glow shows with its arrow
    expect(hasMark(d, { type: 'check', square: 'e8' })).toBe(true);
  });

  it('pin: a line from the attacker through the pinned piece to the king; the pinned piece tries a step and springs back', () => {
    const d = expectWellFormed(demoScript('pin', U9, 'f1b5'));
    expect(d.slots).toEqual({ behind: 'king' });
    expect(hasMark(d, { type: 'arrow-attack', from: 'b5', to: 'e8' })).toBe(true);
    const away = d.steps.find((s) => s.marks.some((m) => m.type === 'ghost' && m.piece === 'bn' && m.from === 'c6'));
    const back = d.steps.find((s) => s.marks.some((m) => m.type === 'ghost' && m.piece === 'bn' && m.square === 'c6'));
    expect(away).toBeDefined();
    expect(back).toBeDefined();
    expect(back!.atMs).toBeGreaterThan(away!.atMs);
    expect(away!.hide).toEqual(['c6']);
  });

  it('discovered check: the front piece steps away and the line opens from the rook to the king, with the check glow', () => {
    const d = expectWellFormed(demoScript('discoveredCheck', U10, 'e4c5'));
    expect(d.steps[0].marks).toContainEqual({ type: 'ghost', piece: 'wn', square: 'c5', from: 'e4' });
    expect(d.steps[0].hide).toEqual(['e4']);
    const open = d.steps[1];
    expect(open.marks).toContainEqual({ type: 'arrow-attack', from: 'e1', to: 'e8' });
    expect(open.marks).toContainEqual({ type: 'check', square: 'e8' });
  });

  it('never changes the position it was given', () => {
    const secrets: [SecretKind, string, string][] = [
      ['castling', U6, 'e1g1'],
      ['enPassant', U5, 'e5d6'],
      ['promotion', U7, 'e7e8q'],
      ['fork', U8, 'b5c7'],
      ['pin', U9, 'f1b5'],
      ['discoveredCheck', U10, 'e4c5'],
    ];
    for (const [secret, fen, uci] of secrets) expect(demoScript(secret, fen, uci)?.fen).toBe(fen);
  });

  it('refuses a move that is not legal or not that kind of move', () => {
    expect(demoScript('castling', U6, 'e1e3')).toBeNull();
    expect(demoScript('castling', U6, 'f3g5')).toBeNull();
    expect(demoScript('enPassant', U5, 'd2d4')).toBeNull();
    expect(demoScript('fork', 'not a fen', 'b5c7')).toBeNull();
  });
});

describe('EXPLAIN demos', () => {
  it('uses the live board when the player has the secret right now', () => {
    const d = expectWellFormed(explainDemo('castling', U6, 'w'));
    expect(d).toMatchObject({ fen: U6, uci: 'e1g1' });
  });

  it('falls back to a textbook position, turned round for Black', () => {
    const black = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const castle = expectWellFormed(explainDemo('castling', black, 'b'));
    expect(castle.uci).toBe('e8g8');
    expect(load(castle.fen).turn()).toBe('b');
    const ep = expectWellFormed(explainDemo('enPassant', black, 'b'));
    expect(ep.uci).toBe('e4d3');
    expect(ep.steps[0].marks).toContainEqual({ type: 'trail', from: 'd2', to: 'd4' });
    expectWellFormed(explainDemo('promotion', START, 'w'));
    expectWellFormed(explainDemo('fork', START, 'w'));
    expect(expectWellFormed(explainDemo('pin', START, 'w')).slots).toEqual({ behind: 'king' });
  });

  it('turns every textbook example round for Black, with Black to move', () => {
    const black = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    for (const topic of ['castling', 'enPassant', 'promotion', 'fork', 'pin'] as const) {
      const d = expectWellFormed(explainDemo(topic, black, 'b'));
      expect(load(d.fen).turn()).toBe('b');
      // the piece that makes the secret move is Black's (pin and en passant also ghost a White piece)
      const mover = ghosts(d).find((m) => m.from === d.uci.slice(0, 2));
      expect(mover?.piece?.[0]).toBe('b');
    }
    const fork = explainDemo('fork', black, 'b')!;
    expect(fork.uci).toBe('b4c2');
    expect(hasMark(fork, { type: 'check', square: 'e1' })).toBe(true);
  });

  it('shows a piece as a ghost on a clear square with where it can go', () => {
    const knight = expectWellFormed(explainDemo('n', START, 'w'));
    expect(knight.lineId).toBe('explain.piece');
    expect(knight.slots).toEqual({ piece: 'knight' });
    const shown = knight.steps[1].marks;
    expect(shown).toContainEqual({ type: 'ghost', piece: 'wn', square: 'd4' });
    expect(shown.filter((m) => m.type === 'safe')).toHaveLength(8);
    const queen = expectWellFormed(explainDemo('q', START, 'w'));
    expect(queen.steps[1].marks.filter((m) => m.type === 'trail')).toHaveLength(8);
    const pawn = expectWellFormed(explainDemo('p', START, 'w'));
    expect(pawn.steps[1].marks).toEqual([
      { type: 'ghost', piece: 'wp', square: 'd2' },
      { type: 'safe', square: 'd3' },
      { type: 'safe', square: 'd4' },
    ]);
  });

  it('has no demo for check, checkmate or stalemate', () => {
    expect(explainDemo('check', START, 'w')).toBeNull();
    expect(explainDemo('checkmate', START, 'w')).toBeNull();
    expect(explainDemo('stalemate', START, 'w')).toBeNull();
  });
});

describe('Watch why playback: sequenceDemo and threatDemo', () => {
  it('sequenceDemo animates up to 3 plies with step badges and castling rook glide', () => {
    const d = sequenceDemo(U6, ['e1g1', 'g8f6', 'd2d3'], 'w');
    expect(d).not.toBeNull();
    // initial focus + 3 move steps + final fade
    expect(d!.steps).toHaveLength(5);
    expect(d!.steps[1].marks).toContainEqual({ type: 'ghost', piece: 'wk', from: 'e1', square: 'g1' });
    expect(d!.steps[1].marks).toContainEqual({ type: 'ghost', piece: 'wr', from: 'h1', square: 'f1' });
    expect(d!.steps[1].marks).toContainEqual({ type: 'step', n: 1, square: 'g1' });
    expect(d!.steps[2].marks).toContainEqual({ type: 'ghost', piece: 'bn', from: 'g8', square: 'f6' });
    expect(d!.steps[2].marks).toContainEqual({ type: 'step', n: 2, square: 'f6' });
    expect(d!.steps[3].marks).toContainEqual({ type: 'ghost', piece: 'wp', from: 'd2', square: 'd3' });
    expect(d!.steps[3].marks).toContainEqual({ type: 'step', n: 3, square: 'd3' });
    expect(d!.steps[4].dim).toBe(false);
  });

  it('threatDemo shows an opponent capture and optional player recapture without altering turn', () => {
    // Black queen on d8 threatens White knight on g5, guarded by bishop on c1 (d-pawn moved to d3)
    const guardedFen = 'rnbqkbnr/pppp1ppp/8/4p1N1/4P3/3P4/PPP2PPP/RNBQKB1R w KQkq - 0 4';
    const d = threatDemo(guardedFen, 'd8g5', 'w', 'c1g5');
    expect(d).not.toBeNull();
    expect(d!.steps).toHaveLength(4);
    expect(d!.steps[1].marks).toContainEqual({ type: 'ghost', piece: 'bq', from: 'd8', square: 'g5' });
    expect(d!.steps[1].marks).toContainEqual({ type: 'step', n: 1, square: 'g5' });
    expect(d!.steps[2].marks).toContainEqual({ type: 'ghost', piece: 'wb', from: 'c1', square: 'g5' });
    expect(d!.steps[2].marks).toContainEqual({ type: 'step', n: 2, square: 'g5' });
  });
});
