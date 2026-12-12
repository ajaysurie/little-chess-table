import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWorker } from '../../src/engine/EngineWorker';
import type { EngineLine } from '../../src/chess/types';
import type { SecretHit, SecretMoveEvent, SecretsState } from '../../src/game/secrets';
import { SECRETS_START, availableSecrets, playedSecrets, secretsReducer } from '../../src/game/secrets';
import { load, playUci } from '../../src/chess/rules';
import { nodeEngine } from './helpers/nodeEngine';

const U5 = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
/** Black to play d7d5, which makes U5. */
const U5_BEFORE = 'rnbqkbnr/1ppppppp/p7/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2';
const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const U7 = '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1';
const U8 = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
const U9 = '4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1';
const U10 = '4k3/8/8/8/4N3/8/8/4RK2 w - - 0 1';
const BACK_RANK = 'r3r1k1/5ppp/4q3/1N6/8/8/5PPP/6K1 w - - 0 1';

function after(fen: string, uci: string): string {
  const c = load(fen);
  if (!playUci(c, uci)) throw new Error(`illegal ${uci}`);
  return c.fen();
}

function withMoveNumber(fen: string, n: number): string {
  return fen.replace(/\d+$/, String(n));
}

describe('secret detection (DESIGN.md 8.3)', () => {
  it('U5: en passant is available to the player, and only on the player turn', () => {
    const hits = availableSecrets(U5, undefined, 'w');
    expect(hits.map((h) => [h.secret, h.by, h.motif.move.uci])).toEqual([['enPassant', 'player', 'e5d6']]);
    expect(availableSecrets(U5, undefined, 'b')).toEqual([]);
    expect(playedSecrets(U5, 'e5d6', 'player').map((h) => h.secret)).toEqual(['enPassant']);
  });

  it('U6: castling e1g1 is legal, never offered, and found when played', () => {
    expect(load(U6).moves({ verbose: true }).some((m) => m.from === 'e1' && m.to === 'g1')).toBe(true);
    expect(availableSecrets(U6, undefined, 'w').some((h) => h.secret === 'castling')).toBe(false);
    expect(playedSecrets(U6, 'e1g1', 'player').map((h) => h.secret)).toEqual(['castling']);
  });

  it('U7: four promotion moves on e8; the pawn is almost there because the new queen is safe', () => {
    expect(load(U7).moves({ verbose: true }).filter((m) => m.to === 'e8' && m.isPromotion())).toHaveLength(4);
    expect(availableSecrets(U7, undefined, 'w').map((h) => [h.secret, h.motif.move.uci])).toEqual([['promotion', 'e7e8q']]);
    // with the black king beside e8 the new queen would be taken
    expect(availableSecrets('8/3kP3/8/8/8/8/6K1/8 w - - 0 1', undefined, 'w')).toEqual([]);
    expect(playedSecrets(U7, 'e7e8q', 'player').map((h) => h.secret)).toEqual(['promotion']);
    expect(playedSecrets(U7, 'e7e8n', 'opponent').map((h) => [h.secret, h.by])).toEqual([['promotion', 'opponent']]);
  });

  it('U8 to U10 geometry: tactics need the engine before they count', () => {
    expect(playedSecrets(U8, 'b5c7', 'player')).toEqual([]);
    expect(playedSecrets(U8, 'b5c7', 'player', { bestBefore: 0, after: 0 }).map((h) => h.secret)).toEqual(['fork']);
    expect(load(after(U9, 'f1b5')).moves({ square: 'c6' })).toHaveLength(0);
    expect(playedSecrets(U9, 'f1b5', 'player', { bestBefore: 0, after: 0 }).map((h) => h.secret)).toEqual(['pin']);
  });
});

describe('secrets confirmed by the real engine', () => {
  let engine: EngineWorker;
  beforeAll(async () => {
    engine = await nodeEngine('analyst', 32);
  });
  afterAll(() => engine.dispose());

  async function lines(fen: string): Promise<EngineLine[]> {
    await engine.newGame();
    const r = await engine.search({ fen, multipv: 3, depth: 12, movetime: 700 });
    if (!r) throw new Error('engine gave no answer');
    return r.lines;
  }

  async function scores(fen: string, uci: string): Promise<{ bestBefore: number; after: number }> {
    const before = await lines(fen);
    const next = await lines(after(fen, uci));
    return { bestBefore: before[0].scoreCp, after: -next[0].scoreCp };
  }

  it('played: U8 fork with targets a8 and e8, U9 pin', async () => {
    const [fork] = playedSecrets(U8, 'b5c7', 'player', await scores(U8, 'b5c7'));
    expect(fork.secret).toBe('fork');
    expect([...(fork.motif.targets ?? [])].sort()).toEqual(['a8', 'e8']);
    const [pin] = playedSecrets(U9, 'f1b5', 'player', await scores(U9, 'f1b5'));
    expect(pin).toMatchObject({ secret: 'pin', motif: { pinned: 'c6', behind: 'e8' } });
  });

  it('played: U10 Nc5 is a discovered check from e1; Nd6, a double check, finds the same secret', async () => {
    const [disc] = playedSecrets(U10, 'e4c5', 'player', await scores(U10, 'e4c5'));
    expect(disc).toMatchObject({ secret: 'discoveredCheck', motif: { kind: 'discoveredCheck', checkers: ['e1'] } });
    const [dbl] = playedSecrets(U10, 'e4d6', 'player', await scores(U10, 'e4d6'));
    expect(dbl).toMatchObject({ secret: 'discoveredCheck', motif: { kind: 'doubleCheck', checkers: ['d6', 'e1'] } });
  });

  it('available: the U8 fork is a secret; a fork that walks into mate is not', async () => {
    expect(availableSecrets(U8, await lines(U8), 'w').map((h) => [h.secret, h.motif.move.uci])).toEqual([['fork', 'b5c7']]);
    expect(availableSecrets(BACK_RANK, await lines(BACK_RANK), 'w').some((h) => h.secret === 'fork')).toBe(false);
  });

  it('played by the opponent: a losing fork earns no badge', async () => {
    const s = await scores(BACK_RANK, 'b5c7');
    expect(playedSecrets(BACK_RANK, 'b5c7', 'opponent', s)).toEqual([]);
  });
});

describe('badge rules (8.3, Kid Mode)', () => {
  const castle = (by: 'player' | 'opponent'): SecretMoveEvent => ({ by, fenBefore: U6, move: 'e1g1', played: playedSecrets(U6, 'e1g1', by) });
  const enPassant = (by: 'player' | 'opponent'): SecretMoveEvent => ({ by, fenBefore: U5, move: 'e5d6', played: playedSecrets(U5, 'e5d6', by) });
  const promote = (by: 'player' | 'opponent'): SecretMoveEvent => ({ by, fenBefore: U7, move: 'e7e8q', played: playedSecrets(U7, 'e7e8q', by) });
  const fork = (by: 'player' | 'opponent'): SecretMoveEvent => ({
    by,
    fenBefore: U8,
    move: 'b5c7',
    played: playedSecrets(U8, 'b5c7', by, { bestBefore: 0, after: 0 }),
  });

  function play(events: SecretMoveEvent[], state: SecretsState = SECRETS_START) {
    const shows = [];
    for (const e of events) {
      const r = secretsReducer(state, e);
      state = r.state;
      shows.push(r.show);
    }
    return { state, shows };
  }

  it('castling by the player: badge and chime the first time only', () => {
    const { state, shows } = play([castle('player'), castle('player')]);
    expect(shows[0]).toMatchObject({ kind: 'badge', secret: 'castling', chime: true, lineId: 'secret.found', slots: { secret: 'castling' } });
    expect(shows[1].kind).toBe('none');
    expect(state.records.castling).toEqual({ fen: U6, move: 'e1g1', by: 'player', badges: 1 });
  });

  it('castling by the opponent first: badge with no chime; his own first castling still earns its badge', () => {
    const { state, shows } = play([castle('opponent'), castle('opponent'), castle('player'), castle('player')]);
    expect(shows.map((s) => [s.kind, s.chime, s.lineId])).toEqual([
      ['badge', false, 'secret.seen'],
      ['none', false, undefined],
      ['badge', true, 'secret.found'],
      ['none', false, undefined],
    ]);
    expect(state.records.castling).toMatchObject({ by: 'player', badges: 2 });
  });

  it('en passant: a badge every time, with a chime only when he plays it; after three badges only a glint', () => {
    const { state, shows } = play([enPassant('opponent'), enPassant('player'), enPassant('player'), enPassant('player')]);
    expect(shows.map((s) => [s.kind, s.chime, s.lineId])).toEqual([
      ['badge', false, 'secret.seen'],
      ['badge', true, 'secret.found'],
      ['badge', true, 'secret.found'],
      ['glint', false, undefined],
    ]);
    expect(shows[0].slots).toEqual({ secret: 'en passant' });
    // his own find replaced the opponent's, so the tray replays his move
    expect(state.records.enPassant).toMatchObject({ by: 'player', badges: 3, fen: U5, move: 'e5d6' });
  });

  it('promotion: every time he promotes; the opponent only the first time', () => {
    const { shows } = play([promote('opponent'), promote('opponent'), promote('player')]);
    expect(shows.map((s) => [s.kind, s.chime])).toEqual([
      ['badge', false],
      ['none', false],
      ['badge', true],
    ]);
  });

  it('fork: named badge and chime for him, a plain badge for the opponent, a glint after the third', () => {
    const { shows } = play([fork('player'), fork('opponent'), fork('player'), fork('player')]);
    expect(shows.map((s) => [s.kind, s.chime, s.lineId])).toEqual([
      ['badge', true, 'secret.found'],
      ['badge', false, 'secret.seen'],
      ['badge', true, 'secret.found'],
      ['glint', false, undefined],
    ]);
    expect(shows[0].slots).toEqual({ secret: 'fork' });
    expect(shows[0].motif?.kind).toBe('fork');
  });

  it('a nudge on the same move goes first: nothing shows and nothing is saved', () => {
    const r = secretsReducer(SECRETS_START, { ...castle('player'), nudgeOpen: true });
    expect(r.show).toMatchObject({ kind: 'none', waitForNudge: true });
    expect(r.state).toBe(SECRETS_START);
    expect(secretsReducer(r.state, castle('player')).show.kind).toBe('badge');
  });

  it('available en passant: always a badge, with nothing saved', () => {
    const event: SecretMoveEvent = { by: 'opponent', fenBefore: U5_BEFORE, move: 'd7d5', played: [], available: availableSecrets(U5, undefined, 'w') };
    const first = secretsReducer(SECRETS_START, event);
    expect(first.show).toMatchObject({ kind: 'badge', secret: 'enPassant', chime: false, lineId: 'secret.hidden' });
    expect(first.state.records).toEqual({});
    expect(secretsReducer(first.state, event).show.kind).toBe('badge');
  });

  it('a pawn almost there: the first 2 times only', () => {
    const event: SecretMoveEvent = { by: 'opponent', fenBefore: U7, move: 'g7g8', played: [], available: availableSecrets(U7, undefined, 'w') };
    const { state, shows } = play([event, event, event]);
    expect(shows.map((s) => s.kind)).toEqual(['pawn-close', 'pawn-close', 'none']);
    expect(shows[0]).toMatchObject({ secret: 'promotion', lineId: 'secret.pawn-close', chime: false });
    expect(state.pawnCloseShown).toBe(2);
  });

  it('a face-down medallion at most once in 4 moves', () => {
    const forkHit: SecretHit = playedSecrets(U8, 'b5c7', 'player', { bestBefore: 0, after: 0 })[0];
    const at = (n: number): SecretMoveEvent => ({ by: 'opponent', fenBefore: withMoveNumber(U8, n), move: 'e8d8', played: [], available: [forkHit] });
    const { shows } = play([at(5), at(7), at(9), at(2)]);
    expect(shows.map((s) => s.kind)).toEqual(['facedown', 'none', 'facedown', 'facedown']);
    expect(shows[0]).toMatchObject({ secret: 'fork', chime: false, slots: {}, tapLineId: 'secret.hidden.fork' });
    expect(shows[0].lineId).toBeUndefined();
  });

  it('one badge per move: what the opponent played goes before what the player could play', () => {
    const event: SecretMoveEvent = { ...castle('opponent'), available: availableSecrets(U5, undefined, 'w') };
    const r = secretsReducer(SECRETS_START, event);
    expect(r.show).toMatchObject({ kind: 'badge', secret: 'castling' });
  });
});
