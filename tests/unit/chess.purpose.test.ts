import { describe, expect, it } from 'vitest';
import { moveFacts, tryMoveFacts } from '../../src/chess/purpose';

const U1 = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const U13 = 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4';

function detail(fen: string, uci: string, purpose: string) {
  return moveFacts(fen, uci).details.find((d) => d.purpose === purpose);
}

describe('why a move was played (DESIGN.md 6.5)', () => {
  it('describes the move itself', () => {
    const f = moveFacts(U13, 'b5c6');
    expect(f).toMatchObject({ san: 'Bxc6', uci: 'b5c6', from: 'b5', to: 'c6', color: 'w', piece: 'b', captured: 'n' });
    expect(f).toMatchObject({ gaveCheck: false, castled: false, enPassant: false, gift: false });
    expect(f.details.map((d) => d.purpose)).toEqual(f.purposes);
  });

  it('1. gift comes first and rings the piece left open', () => {
    // the knight steps where the a3 pawn takes it for nothing
    const f = moveFacts('4k3/8/2n5/8/8/P7/8/4K3 b - - 0 1', 'c6b4', { gift: true });
    expect(f.gift).toBe(true);
    expect(f.purposes[0]).toBe('gift');
    expect(f.details[0]).toMatchObject({ victimSquare: 'b4', victimPiece: 'n', from: 'a3', to: 'b4' });
  });

  it('2. check comes before a capture, with the checker and the king', () => {
    const f = moveFacts('4k3/8/8/1p6/8/8/8/4KB2 w - - 0 1', 'f1b5');
    expect(f.purposes.slice(0, 2)).toEqual(['gave-check', 'took-free-piece']);
    expect(f.details[0]).toMatchObject({ from: 'b5', to: 'e8', victimSquare: 'e8', victimPiece: 'k' });
    expect(f.gaveCheck).toBe(true);
  });

  it('3. captures: free, an even trade, or a capture that is taken back', () => {
    expect(moveFacts('4k3/8/8/n7/8/8/8/R3K3 w - - 0 1', 'a1a5').purposes[0]).toBe('took-free-piece');
    expect(detail('4k3/8/8/n7/8/8/8/R3K3 w - - 0 1', 'a1a5', 'took-free-piece')).toMatchObject({ victimSquare: 'a5', victimPiece: 'n' });
    expect(moveFacts(U13, 'b5c6').purposes[0]).toBe('traded');
    // pawn takes a knight that a pawn guards: something takes back, and the trade is not even
    expect(moveFacts('4k3/8/3p4/4n3/3P4/8/8/4K3 w - - 0 1', 'd4e5').purposes[0]).toBe('took-piece');
  });

  it('3. en passant names the passed pawn square', () => {
    const f = moveFacts('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', 'e5d6');
    expect(f.enPassant).toBe(true);
    expect(f.details[0]).toMatchObject({ purpose: 'took-free-piece', victimSquare: 'd5', victimPiece: 'p' });
  });

  it('4. a piece in danger that moves away', () => {
    // the d5 pawn attacks the e4 knight; Nc3 also attacks that pawn, which nothing guards
    const f = moveFacts('4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1', 'e4c3');
    expect(f.purposes.slice(0, 2)).toEqual(['moved-out-of-danger', 'attacks-free-piece']);
    expect(f.details[1]).toMatchObject({ from: 'c3', to: 'd5', victimSquare: 'd5', victimPiece: 'p' });
  });

  it('5. attacks a guarded piece: an attack arrow onto the victim', () => {
    // the bishop goes to e3 and looks at the c5 rook, which the b6 pawn guards
    const f = moveFacts('4k3/8/1p6/2r5/8/8/3B4/4K3 w - - 0 1', 'd2e3');
    expect(f.purposes[0]).toBe('attacks-piece');
    expect(f.details[0]).toMatchObject({ from: 'e3', to: 'c5', victimSquare: 'c5', victimPiece: 'r' });
  });

  it('6. guards another piece that was in danger', () => {
    // the c4 knight attacks the b2 bishop; Rb1 protects it
    const f = moveFacts('4k3/8/8/8/2n5/8/1B6/R3K3 w - - 0 1', 'a1b1');
    expect(f.purposes[0]).toBe('guards-piece');
    expect(f.details[0]).toMatchObject({ from: 'b1', to: 'b2', guardSquare: 'b2', guardPiece: 'b' });
  });

  it('7. castled and promoted', () => {
    const castle = moveFacts(U6, 'e1g1');
    expect(castle.castled).toBe(true);
    expect(castle.purposes[0]).toBe('castled');
    const promo = moveFacts('8/P3k3/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q');
    expect(promo.promotion).toBe('q');
    expect(promo.purposes[0]).toBe('promoted');
  });

  it('8. opened a line: the bishop behind the knight now reaches the rook', () => {
    const f = moveFacts('4k3/6r1/8/8/8/2N5/1B6/4K3 w - - 0 1', 'c3b5');
    expect(f.purposes).toContain('attacks-free-piece');
    expect(f.purposes).toContain('opened-line');
    expect(detail('4k3/6r1/8/8/8/2N5/1B6/4K3 w - - 0 1', 'c3b5', 'opened-line')).toMatchObject({
      behindSquare: 'b2',
      behindPiece: 'b',
      from: 'b2',
      to: 'g7',
      victimPiece: 'r',
    });
  });

  it('9. developed, took the centre, and catches early queen sorties', () => {
    expect(moveFacts(U1, 'f1c4').purposes[0]).toBe('developed');
    expect(moveFacts('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4').purposes[0]).toBe('took-centre');
    expect(moveFacts('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 13', 'e2e4').purposes).not.toContain('took-centre');
    // Early queen move (e.g. Qf6 in the opening) is caught as early-queen, never hollow filler
    const earlyQ = moveFacts('rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 2', 'd8f6');
    expect(earlyQ.purposes[0]).toBe('early-queen');
    // Scholar's mate threat: Qh5 with Bc4 threatens Qxf7#
    const mateThreat = moveFacts('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3', 'd1h5');
    expect(mateThreat.purposes).toContain('threatens-mate');
  });

  it('10. otherwise improved the piece', () => {
    const f = moveFacts(U1, 'f3g5');
    expect(f.purposes).toEqual(['improved-piece']);
    expect(f.details[0]).toMatchObject({ from: 'f3', to: 'g5', piece: 'n' });
  });

  it('an illegal move: tryMoveFacts gives null, moveFacts throws', () => {
    expect(tryMoveFacts(U1, 'e1e3')).toBeNull();
    expect(() => moveFacts(U1, 'e1e3')).toThrow();
  });
});
