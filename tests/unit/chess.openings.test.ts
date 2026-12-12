import { describe, expect, it } from 'vitest';
import table from '../../src/data/openings.json';
import { OPENING_IDEAS, openingFamily, openingIdea } from '../../src/data/opening-ideas';
import { openingFor, openingKey } from '../../src/chess/openings';
import { Chess, START_FEN } from '../../src/chess/rules';

/** FENs from the start through each move. */
function fensOf(sans: string[]): string[] {
  const c = new Chess();
  const out = [c.fen()];
  for (const san of sans) {
    c.move(san);
    out.push(c.fen());
  }
  return out;
}

describe('opening names (DESIGN.md 8.6)', () => {
  it('after 1.e4 e5 2.Nf3 Nc6 3.Bc4 it is the Italian Game', () => {
    expect(openingFor(fensOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']), table)).toEqual({ eco: 'C50', name: 'Italian Game' });
  });

  it('the deepest match wins, and a move out of the book keeps the last name', () => {
    const deeper = openingFor(fensOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']), table);
    expect(deeper?.name.startsWith('Italian Game:')).toBe(true);
    const out = openingFor(fensOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'Kf1', 'Kf8']), table);
    expect(out).toEqual(deeper);
  });

  it('no name for the start position or an empty game', () => {
    expect(openingFor([START_FEN], table)).toBeUndefined();
    expect(openingFor([], table)).toBeUndefined();
  });

  it('a FEN that keeps an en passant square with no capture still finds its name', () => {
    // after 1.e4 chess.js writes "-"; another source may write "e3"
    const withEp = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
    expect(openingKey(withEp)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -');
    expect(openingFor([withEp], table)?.name).toBe("King's Pawn Game");
  });

  it('the table is plain [ECO, name] pairs keyed by four FEN fields', () => {
    const entries = Object.entries(table);
    expect(entries.length).toBeGreaterThan(3000);
    for (const [key, value] of entries) {
      expect(key.split(' ')).toHaveLength(4);
      expect(value).toHaveLength(2);
      expect(value[0]).toMatch(/^[A-E]\d\d$/);
    }
  });
});

describe('opening ideas (Appendix C)', () => {
  it('keyed by the family, the part before the colon', () => {
    expect(openingFamily('Italian Game: Two Knights Defense')).toBe('Italian Game');
    expect(openingIdea('Italian Game: Two Knights Defense')).toBe(OPENING_IDEAS['Italian Game']);
    expect(openingIdea("King's Gambit Accepted: Fischer Defense")).toBe(OPENING_IDEAS["King's Gambit"]);
  });

  it('families not listed have no line', () => {
    expect(openingIdea("Queen's Pawn Game: Chigorin Variation")).toBeUndefined();
    expect(openingIdea("King's Pawn Game")).toBeUndefined();
    expect(openingIdea('constructor')).toBeUndefined();
  });

  it('a family with a trailing qualifier falls back to the part before the comma', () => {
    expect(openingIdea('London System, with Be2')).toBe(OPENING_IDEAS['London System']);
  });

  it('every listed family is a real family in the table', () => {
    const families = new Set(Object.values(table).map(([, name]) => openingFamily(name)));
    for (const family of Object.keys(OPENING_IDEAS)) expect(families.has(family)).toBe(true);
  });
});
