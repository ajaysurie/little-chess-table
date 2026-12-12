import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import type { EngineLine } from '../../src/chess/types';
import { ENDGAME_LINES, endgameIdeas, isEndgameMaterial, isPassedPawn } from '../../src/chess/endgame';
import { inTopLines } from '../../src/chess/motifs';
import { Chess, SQUARES, START_FEN, load } from '../../src/chess/rules';
import { nodeEngine } from './helpers/nodeEngine';

function kinds(fen: string, lines?: EngineLine[]): string[] {
  return endgameIdeas(fen, 'w', lines).map((i) => i.lineId);
}

describe('endgame ideas from the position alone (DESIGN.md 8.6)', () => {
  it('nothing outside the endgame', () => {
    expect(endgameIdeas(START_FEN, 'w')).toEqual([]);
    expect(isEndgameMaterial(load(START_FEN))).toBe(false);
  });

  it('insufficient material is the only line', () => {
    expect(endgameIdeas('8/8/4k3/8/8/4K3/8/8 w - - 0 1', 'w')).toEqual([
      { kind: 'insufficient', lineId: 'endgame.insufficient', slots: {}, side: 'w' },
    ]);
    expect(ENDGAME_LINES['endgame.insufficient']).toBe('Neither side can mate. Draw.');
  });

  it('the box: a rook on the fourth rank holds the lone king to the files b to h of ranks 5 to 8', () => {
    const [box] = endgameIdeas('8/8/8/3k4/R7/8/8/4K3 w - - 0 1', 'w');
    expect(box.kind).toBe('box');
    const expected = 'bcdefgh'.split('').flatMap((f) => [5, 6, 7, 8].map((r) => `${f}${r}`));
    expect([...(box.box ?? [])].sort()).toEqual(expected.sort());
  });

  it('the box with a queen: every square in it is free of the queen and the king', () => {
    const fen = '8/8/8/3k4/8/8/8/Q3K3 w - - 0 1';
    const [box] = endgameIdeas(fen, 'w');
    expect(box.kind).toBe('box');
    const board = new Chess(fen);
    board.remove('d5');
    const squares = new Set(box.box);
    expect(squares.has('d5')).toBe(true);
    for (const sq of squares) if (sq !== 'd5') expect(board.isAttacked(sq, 'w')).toBe(false);
    // the box is the whole region: no free square next to it is left out
    for (const sq of SQUARES) {
      if (squares.has(sq) || board.isAttacked(sq, 'w') || board.get(sq)) continue;
      const touches = [...squares].some((s) => Math.abs(s.charCodeAt(0) - sq.charCodeAt(0)) <= 1 && Math.abs(s.charCodeAt(1) - sq.charCodeAt(1)) <= 1);
      expect(touches).toBe(false);
    }
    // only for the side with the queen
    expect(endgameIdeas(fen, 'b').some((i) => i.kind === 'box')).toBe(false);
  });

  it('passed pawns: no enemy pawn ahead on its file or the two beside it', () => {
    const c = load('4k3/8/8/1p6/P1P5/8/7P/4K3 w - - 0 1');
    expect(isPassedPawn(c, 'h2')).toBe(true);
    expect(isPassedPawn(c, 'a4')).toBe(false);
    expect(isPassedPawn(c, 'c4')).toBe(false);
    expect(isPassedPawn(c, 'b5')).toBe(false);
  });

  it('the square of the pawn, with the side to move counted', () => {
    // White to move: the king on d6 is inside, the king on e6 is not
    expect(kinds('8/8/3k4/P7/8/8/8/4K3 w - - 0 1')).toContain('endgame.square.inside');
    expect(kinds('8/8/4k3/P7/8/8/8/4K3 w - - 0 1')).toContain('endgame.square.outside');
    // Black to move: the king on e6 steps in, and the square drawn includes it
    const black = endgameIdeas('8/8/4k3/P7/8/8/8/4K3 b - - 0 1', 'w').find((i) => i.kind === 'pawn-square');
    expect(black?.lineId).toBe('endgame.square.inside');
    expect(black?.box).toContain('e6');
    expect(black?.slots).toEqual({ file: 'a' });
  });

  it('the opposition: the side not to move has it', () => {
    const idea = endgameIdeas('8/4k3/8/4K3/4P3/8/8/8 b - - 0 1', 'w').find((i) => i.kind === 'opposition');
    expect(idea).toMatchObject({ lineId: 'endgame.opposition', slots: { side: 'White' }, side: 'w', guard: { from: 'e5', to: 'e7' } });
    const white = endgameIdeas('8/4k3/8/4K3/4P3/8/8/8 w - - 0 1', 'w').find((i) => i.kind === 'opposition');
    expect(white?.slots).toEqual({ side: 'Black' });
  });

  it('ideas that need a move are not offered without engine lines', () => {
    expect(kinds('8/1k6/8/2P5/8/8/8/R5K1 w - - 0 1')).toEqual([]);
  });
});

describe('endgame ideas checked by the real engine', () => {
  let engine: EngineWorker;
  beforeAll(async () => {
    engine = await nodeEngine('analyst', 32);
  });
  afterAll(() => engine.dispose());

  /** The facts profile on a cleared hash, so each position gets the same lines whatever ran before. */
  async function lines(fen: string): Promise<EngineLine[]> {
    await engine.newGame();
    const r = await engine.search({ fen, multipv: 3, depth: 12, movetime: 700 });
    if (!r) throw new Error('engine gave no answer');
    return r.lines;
  }

  it('the rule of the square agrees with the engine: inside draws, outside wins', async () => {
    const inside = ['8/8/3k4/P7/8/8/8/4K3 w - - 0 1', '8/8/4k3/P7/8/8/8/4K3 b - - 0 1'];
    const outside = ['8/8/4k3/P7/8/8/8/4K3 w - - 0 1', '8/8/8/P7/8/8/6k1/4K3 w - - 0 1'];
    for (const fen of inside) {
      expect(kinds(fen)).toContain('endgame.square.inside');
      const white = (await lines(fen))[0].scoreCp * (fen.includes(' w ') ? 1 : -1);
      expect(Math.abs(white)).toBeLessThan(100);
    }
    for (const fen of outside) {
      expect(kinds(fen)).toContain('endgame.square.outside');
      expect((await lines(fen))[0].scoreCp).toBeGreaterThan(400);
    }
  });

  it('each move-backed idea is offered where the engine plays its move', async () => {
    const cases: [string, string][] = [
      // the rook goes behind its passed c-pawn
      ['6k1/2r5/2P5/8/8/8/6PP/R5K1 w - - 0 1', 'endgame.rook-behind'],
      // push the passed c-pawn
      ['8/8/2P1k3/8/8/8/r5PP/2R3K1 w - - 0 1', 'endgame.passed'],
      // blockade the black d-pawn that its rook protects
      ['3r2k1/5ppp/8/8/8/3p4/5PPP/2R3K1 w - - 0 1', 'endgame.passed.theirs'],
      // the king walks to the centre
      ['8/8/4k3/8/3PP3/8/8/4K3 w - - 0 1', 'endgame.king-centre'],
    ];
    for (const [fen, lineId] of cases) {
      const l = await lines(fen);
      const idea = endgameIdeas(fen, 'w', l).find((i) => i.lineId === lineId);
      expect(idea, `${lineId} in ${fen}`).toBeDefined();
      expect(inTopLines(idea?.move ?? '', l)).toBe(true);
    }
  });

  it('every offered move is in the top 3 within 80 cp', async () => {
    const fens = [
      '8/1k6/8/2P5/8/8/8/R5K1 w - - 0 1',
      '6k1/8/8/8/8/2p5/8/2R3K1 w - - 0 1',
      '8/3P1k2/8/8/8/8/8/4K3 w - - 0 1',
      '8/8/3k4/P7/8/8/8/4K3 w - - 0 1',
      '2r3k1/8/2P5/8/8/8/5PPP/R5K1 w - - 0 1',
    ];
    for (const fen of fens) {
      const l = await lines(fen);
      for (const idea of endgameIdeas(fen, 'w', l)) if (idea.move) expect(inTopLines(idea.move, l)).toBe(true);
    }
  });

  it('the rook-behind idea draws its arrow to the square behind the pawn', async () => {
    const fen = '6k1/2r5/2P5/8/8/8/6PP/R5K1 w - - 0 1';
    const idea = endgameIdeas(fen, 'w', await lines(fen)).find((i) => i.kind === 'rook-behind');
    expect(idea).toMatchObject({ move: 'a1c1', arrow: { from: 'a1', to: 'c1' }, lineId: 'endgame.rook-behind', slots: { file: 'c' } });
  });

  it('a move-backed idea is not offered when it is not the player to move', async () => {
    const fen = '6k1/2r5/2P5/8/8/8/6PP/R5K1 w - - 0 1';
    expect(endgameIdeas(fen, 'b', await lines(fen)).some((i) => i.move)).toBe(false);
  });
});
