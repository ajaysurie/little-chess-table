import { describe, expect, it } from 'vitest';
import { initialTrack, placementFromFen, placementKey, trackPieces } from '../../src/board/pieceTracker';
import type { TrackedState } from '../../src/board/pieceTracker';
import { START_FEN, load, playUci } from '../../src/chess/rules';

function play(fen: string, ...ucis: string[]): string {
  const c = load(fen);
  for (const u of ucis) {
    if (!playUci(c, u)) throw new Error(`illegal ${u} in ${c.fen()}`);
  }
  return c.fen();
}

function track(fen: string): TrackedState {
  return initialTrack(placementFromFen(fen));
}

function idAt(state: TrackedState, square: string): string | undefined {
  return state.pieces.find((p) => p.square === square)?.id;
}

describe('placement helpers', () => {
  it('reads a FEN board and writes it back', () => {
    const p = placementFromFen(START_FEN);
    expect(p.size).toBe(32);
    expect(p.get('e1')).toBe('wk');
    expect(p.get('d8')).toBe('bq');
    expect(p.get('a7')).toBe('bp');
    expect(placementKey(p)).toBe(START_FEN.split(' ')[0]);
  });

  it('gives every piece of a fresh position its own id', () => {
    const s = track(START_FEN);
    expect(new Set(s.pieces.map((p) => p.id)).size).toBe(32);
    expect(s.nextId).toBe(33);
  });
});

describe('pieceTracker: stable identities (DESIGN.md 3.7)', () => {
  it('a quiet move keeps every id and moves one piece', () => {
    const s0 = track(START_FEN);
    const r = trackPieces(s0, placementFromFen(play(START_FEN, 'e2e4')));
    expect(r.moved).toEqual([{ id: idAt(s0, 'e2'), from: 'e2', to: 'e4', fromCode: 'wp', code: 'wp' }]);
    expect(r.removed).toEqual([]);
    expect(r.added).toEqual([]);
    expect(idAt(r.state, 'e4')).toBe(idAt(s0, 'e2'));
    expect(idAt(r.state, 'd2')).toBe(idAt(s0, 'd2'));
  });

  it('a capture moves the taker and removes the victim from its square', () => {
    const before = play(START_FEN, 'e2e4', 'd7d5');
    const s0 = track(before);
    const r = trackPieces(s0, placementFromFen(play(before, 'e4d5')));
    expect(r.moved).toEqual([{ id: idAt(s0, 'e4'), from: 'e4', to: 'd5', fromCode: 'wp', code: 'wp' }]);
    expect(r.removed).toEqual([{ id: idAt(s0, 'd5'), code: 'bp', square: 'd5' }]);
    expect(r.added).toEqual([]);
  });

  it('castling moves the king and the rook, both keep their ids', () => {
    const before = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    const s0 = track(before);
    const r = trackPieces(s0, placementFromFen(play(before, 'e1g1')));
    const byId = new Map(r.moved.map((m) => [m.id, m]));
    expect(byId.get(idAt(s0, 'e1')!)).toMatchObject({ from: 'e1', to: 'g1', code: 'wk' });
    expect(byId.get(idAt(s0, 'h1')!)).toMatchObject({ from: 'h1', to: 'f1', code: 'wr' });
    expect(r.moved).toHaveLength(2);
    expect(r.removed).toEqual([]);
  });

  it('en passant removes the passed pawn from its own square', () => {
    const before = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
    const s0 = track(before);
    const r = trackPieces(s0, placementFromFen(play(before, 'e5d6')));
    expect(r.moved).toEqual([{ id: idAt(s0, 'e5'), from: 'e5', to: 'd6', fromCode: 'wp', code: 'wp' }]);
    expect(r.removed).toEqual([{ id: idAt(s0, 'd5'), code: 'bp', square: 'd5' }]);
  });

  it('a promotion keeps the pawn id and changes its kind', () => {
    const before = '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1';
    const s0 = track(before);
    const r = trackPieces(s0, placementFromFen(play(before, 'e7e8n')));
    expect(r.moved).toEqual([{ id: idAt(s0, 'e7'), from: 'e7', to: 'e8', fromCode: 'wp', code: 'wn' }]);
    expect(r.added).toEqual([]);
    expect(r.removed).toEqual([]);
  });

  it('a capturing promotion keeps the pawn id and removes the victim', () => {
    const before = '3r2k1/4P3/8/8/8/8/6K1/8 w - - 0 1';
    const s0 = track(before);
    const r = trackPieces(s0, placementFromFen(play(before, 'e7d8q')));
    expect(r.moved).toEqual([{ id: idAt(s0, 'e7'), from: 'e7', to: 'd8', fromCode: 'wp', code: 'wq' }]);
    expect(r.removed).toEqual([{ id: idAt(s0, 'd8'), code: 'br', square: 'd8' }]);
  });

  it('a pawn waiting on the last rank for the picker becomes the chosen piece', () => {
    // the board shows the pawn on e8 while the promotion picker is open
    const s0 = track('4P3/6k1/8/8/8/8/6K1/8 w - - 0 1');
    const r = trackPieces(s0, placementFromFen('4N3/6k1/8/8/8/8/6K1/8 b - - 0 1'));
    expect(r.moved).toEqual([{ id: idAt(s0, 'e8'), from: 'e8', to: 'e8', fromCode: 'wp', code: 'wn' }]);
    expect(r.added).toEqual([]);
  });

  it('a take back of a promotion turns the piece back into the pawn', () => {
    const s0 = track('4Q3/6k1/8/8/8/8/6K1/8 b - - 0 1');
    const r = trackPieces(s0, placementFromFen('8/4P1k1/8/8/8/8/6K1/8 w - - 0 1'));
    expect(r.moved).toEqual([{ id: idAt(s0, 'e8'), from: 'e8', to: 'e7', fromCode: 'wq', code: 'wp' }]);
  });

  it('a take back of a capture glides the taker home and brings the victim back with a new id', () => {
    const before = play(START_FEN, 'e2e4', 'd7d5');
    const s0 = track(before);
    const r1 = trackPieces(s0, placementFromFen(play(before, 'e4d5')));
    const r2 = trackPieces(r1.state, placementFromFen(before));
    expect(r2.moved).toEqual([{ id: idAt(s0, 'e4'), from: 'd5', to: 'e4', fromCode: 'wp', code: 'wp' }]);
    expect(r2.added).toHaveLength(1);
    expect(r2.added[0]).toMatchObject({ code: 'bp', square: 'd5' });
    expect(r2.added[0].id).not.toBe(idAt(s0, 'd5'));
    expect(r2.removed).toEqual([]);
  });

  it('only the moving knight moves when two knights could reach the square', () => {
    const before = play(START_FEN, 'g1f3', 'a7a6');
    const s0 = track(before);
    const r = trackPieces(s0, placementFromFen(play(before, 'b1c3')));
    expect(r.moved).toEqual([{ id: idAt(s0, 'b1'), from: 'b1', to: 'c3', fromCode: 'wn', code: 'wn' }]);
    expect(idAt(r.state, 'f3')).toBe(idAt(s0, 'f3'));
  });

  it('a new game sends every piece home by the nearest path and fills in the missing ones', () => {
    const mid = play(START_FEN, 'e2e4', 'd7d5', 'e4d5', 'd8d5', 'b1c3', 'd5a5', 'g1f3', 'g8f6', 'f1c4', 'e7e6', 'e1g1');
    const s0 = track(mid);
    const r = trackPieces(s0, placementFromFen(START_FEN));
    // every piece still on the board keeps its id
    expect(r.removed).toEqual([]);
    for (const p of s0.pieces) expect(r.state.pieces.some((q) => q.id === p.id)).toBe(true);
    // the two captured pawns come back as new pieces
    expect(r.added.map((p) => `${p.code}@${p.square}`).sort()).toEqual(['bp@d7', 'wp@e2']);
    // the castled king and rook walk home
    const king = r.moved.find((m) => m.code === 'wk');
    expect(king).toMatchObject({ from: 'g1', to: 'e1' });
    const rook = r.moved.find((m) => m.from === 'f1');
    expect(rook).toMatchObject({ code: 'wr', to: 'h1' });
    expect(r.state.pieces).toHaveLength(32);
    expect(new Set(r.state.pieces.map((p) => p.id)).size).toBe(32);
  });

  it('pairs pieces without crossing paths', () => {
    const s0 = track('4k3/8/8/8/8/8/8/1RR1K3 w - - 0 1');
    const r = trackPieces(s0, placementFromFen('4k3/8/8/8/8/8/8/R3K2R w - - 0 1'));
    const fromB1 = r.moved.find((m) => m.from === 'b1');
    const fromC1 = r.moved.find((m) => m.from === 'c1');
    expect(fromB1?.to).toBe('a1');
    expect(fromC1?.to).toBe('h1');
  });

  it('loading an unrelated position removes and adds pieces as needed, ids stay unique', () => {
    const s0 = track(START_FEN);
    const r = trackPieces(s0, placementFromFen('8/8/4k3/8/8/4K3/8/7Q w - - 0 1'));
    expect(r.state.pieces).toHaveLength(3);
    expect(r.removed.length).toBe(29);
    const ids = r.state.pieces.map((p) => p.id);
    expect(new Set(ids).size).toBe(3);
    // kings and the queen keep the ids of the nearest old ones
    expect(r.added).toEqual([]);
  });

  it('is pure: the same input gives the same result', () => {
    const s0 = track(START_FEN);
    const next = placementFromFen(play(START_FEN, 'g1f3'));
    expect(trackPieces(s0, next)).toEqual(trackPieces(s0, next));
  });
});
