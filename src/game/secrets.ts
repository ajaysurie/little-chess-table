// Secret moves (DESIGN.md 8.3): which secrets a move played or the player could play now, built on the
// motif detectors, and the Kid Mode badge rules as a pure reducer over the saved records (9.4).
// Grown-Up Mode shows no badges: it tags confirmed motifs in the move list instead.
import type { Color, EngineLine, Motif, MotifKind, SecretKind } from '../chess/types';
import { availableMotifs, playedMotifs } from '../chess/motifs';
import type { PlayedScores } from '../chess/motifs';
import { threatsIn } from '../chess/exchange';
import { playUci, tryLoad } from '../chess/rules';

export type SecretSide = 'player' | 'opponent';

export interface SecretHit {
  secret: SecretKind;
  /** who played it, or 'player' for a secret the player could play now */
  by: SecretSide;
  /** the motif behind it: squares for the demo, the hint ladder and the tray replay */
  motif: Motif;
}

/** Words for the {secret} slot. */
export const SECRET_NAME: Readonly<Record<SecretKind, string>> = {
  castling: 'castling',
  enPassant: 'en passant',
  promotion: 'promotion',
  fork: 'fork',
  pin: 'pin',
  discoveredCheck: 'discovered check',
};

/** The name under "Secret move" on the badge and in the tray. */
export const SECRET_TITLE: Readonly<Record<SecretKind, string>> = {
  castling: 'Castling',
  enPassant: 'En passant',
  promotion: 'Promotion',
  fork: 'Fork',
  pin: 'Pin',
  discoveredCheck: 'Discovered check',
};

/** A double check is a discovered check too, so it finds that secret. */
const SECRET_OF: Partial<Record<MotifKind, SecretKind>> = {
  castling: 'castling',
  enPassant: 'enPassant',
  promotion: 'promotion',
  fork: 'fork',
  pin: 'pin',
  discoveredCheck: 'discoveredCheck',
  doubleCheck: 'discoveredCheck',
};

/** One badge per move: the rarer and more telling secrets go first. */
const PLAYED_ORDER: readonly SecretKind[] = ['enPassant', 'discoveredCheck', 'fork', 'pin', 'promotion', 'castling'];
const AVAILABLE_ORDER: readonly SecretKind[] = ['enPassant', 'promotion', 'fork', 'discoveredCheck', 'pin'];
const TACTICS: ReadonlySet<SecretKind> = new Set<SecretKind>(['fork', 'pin', 'discoveredCheck']);

function hitsFrom(motifs: readonly Motif[], order: readonly SecretKind[], by: SecretSide): SecretHit[] {
  const hits: SecretHit[] = [];
  for (const secret of order) {
    const motif = motifs.find((m) => m.confirmed && SECRET_OF[m.kind] === secret);
    if (motif) hits.push({ secret, by, motif });
  }
  return hits;
}

/**
 * Secrets the move just played, one per secret, best first. Castling, en passant and promotion always
 * count; fork, pin and discovered check count only when `scores` confirm them (6.6, mover's point of view).
 */
export function playedSecrets(fenBefore: string, uci: string, by: SecretSide, scores?: PlayedScores): SecretHit[] {
  return hitsFrom(playedMotifs(fenBefore, uci, scores), PLAYED_ORDER, by);
}

/** The new piece would not be in danger right after the promotion. */
function promotionSafe(fen: string, uci: string): boolean {
  const chess = tryLoad(fen);
  const m = chess ? playUci(chess, uci) : null;
  return !!chess && !!m && !threatsIn(chess).some((t) => t.victimSquare === m.to);
}

/**
 * Secrets the player could play now (empty unless it is the player's turn), best first: en passant
 * whenever it is legal; promotion when a pawn can reach the last rank next move and the new queen would
 * not be in danger; fork, pin and discovered check when `lines` (the facts search of this position)
 * confirm them. Castling is never offered: he knows it.
 */
export function availableSecrets(fen: string, lines: readonly EngineLine[] | undefined, player: Color): SecretHit[] {
  const chess = tryLoad(fen);
  if (!chess || chess.turn() !== player) return [];
  const motifs = availableMotifs(fen, lines, { confirmedOnly: true }).filter((m) => {
    if (m.kind === 'castling') return false;
    if (m.kind === 'promotion') return m.move.promotion === 'q' && promotionSafe(fen, m.move.uci);
    return true;
  });
  return hitsFrom(motifs, AVAILABLE_ORDER, 'player');
}

// ------------------------------------------------------------------------------------ badge rules

/** Saved per secret (DESIGN.md 9.4): where it was first found, by whom, and how many badges it has had. */
export interface SecretRecord {
  fen: string;
  move: string;
  by: SecretSide;
  badges: number;
}

export type SecretRecords = Partial<Record<SecretKind, SecretRecord>>;

export interface SecretsState {
  records: SecretRecords;
  /** "A pawn is almost there" badges shown so far; only the first 2 show */
  pawnCloseShown: number;
  /** move number of the last face-down medallion; at most one in 4 moves */
  lastFacedownMove: number | null;
}

export const SECRETS_START: SecretsState = { records: {}, pawnCloseShown: 0, lastFacedownMove: null };

/** After this many badges for one secret, later ones only glint the Secrets button. */
export const BADGES_BEFORE_GLINT = 3;
/** "A pawn is almost there" shows this many times. */
export const PAWN_CLOSE_TIMES = 2;
/** At most one face-down medallion in this many moves. */
export const FACEDOWN_EVERY = 4;

/**
 * One move that stands (after any nudge was answered with "Play it anyway"). A turn that starts with no
 * move, such as a loaded position, passes that position as `fenBefore`, `move: ''` and `played: []`.
 */
export interface SecretMoveEvent {
  by: SecretSide;
  /** the position before the move (its move number paces the face-down medallion) and the move (UCI); both are saved with a first find for the tray replay */
  fenBefore: string;
  move: string;
  /** playedSecrets for this move */
  played: readonly SecretHit[];
  /** after an opponent's move: availableSecrets for the player in the new position */
  available?: readonly SecretHit[];
  /** a look-closer nudge is open on this move */
  nudgeOpen?: boolean;
}

export type SecretShowKind = 'badge' | 'glint' | 'facedown' | 'pawn-close' | 'none';
export type SecretLineId = 'secret.found' | 'secret.seen' | 'secret.pawn-close' | 'secret.hidden';
export type SecretTapLineId = 'secret.hidden.fork' | 'secret.hidden.pin' | 'secret.hidden.discovered';

/** What the UI shows for one move. */
export interface SecretShow {
  /**
   * badge: rises in the quiet zone, then tucks into the Secrets button. glint: only the Secrets button
   * glints. facedown: a face-down medallion with no name and no words. pawn-close: the badge that says a
   * pawn is almost there. none: nothing.
   */
  kind: SecretShowKind;
  secret?: SecretKind;
  /** play the chime with it */
  chime: boolean;
  /** the coach line that goes with it (Appendix B), if any */
  lineId?: SecretLineId;
  /** {secret}: the secret's name in words */
  slots: Record<string, string>;
  /** squares for the demo or the hint ladder */
  motif?: Motif;
  /** face-down medallion: the first hint step when it is tapped */
  tapLineId?: SecretTapLineId;
  /**
   * A nudge is open on this move, so nothing shows yet and nothing is saved. Dispatch the same event
   * again after "Play it anyway"; drop it after "Try another square".
   */
  waitForNudge: boolean;
}

const NOTHING: SecretShow = { kind: 'none', chime: false, slots: {}, waitForNudge: false };

const TAP_LINE: Readonly<Record<string, SecretTapLineId>> = {
  fork: 'secret.hidden.fork',
  pin: 'secret.hidden.pin',
  discoveredCheck: 'secret.hidden.discovered',
};

function fullMoveNumber(fen: string): number {
  const n = Number(fen.split(' ')[5]);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** The badge a played secret earns before the glint rule, or null for nothing (8.3, Kid Mode). */
function playedBadge(hit: SecretHit, record: SecretRecord | undefined): { lineId: SecretLineId; chime: boolean } | null {
  const byPlayer = hit.by === 'player';
  const found = { lineId: 'secret.found' as const, chime: true };
  const seen = { lineId: 'secret.seen' as const, chime: false };
  switch (hit.secret) {
    case 'castling':
      // first time only, for each side: his own first castling still earns its badge
      if (byPlayer) return record?.by === 'player' ? null : found;
      return record ? null : seen;
    case 'promotion':
      if (byPlayer) return found;
      return record ? null : seen;
    default:
      return byPlayer ? found : seen;
  }
}

function saveFind(records: SecretRecords, hit: SecretHit, event: SecretMoveEvent, badge: boolean): SecretRecords {
  const old = records[hit.secret];
  const badges = (old?.badges ?? 0) + (badge ? 1 : 0);
  let record: SecretRecord = { fen: event.fenBefore, move: event.move, by: hit.by, badges };
  // the first find stays, except that his own find replaces one the opponent made, so the tray replays his move
  if (old && !(hit.by === 'player' && old.by === 'opponent')) record = { ...old, badges };
  return { ...records, [hit.secret]: record };
}

/**
 * The badge rules for one move that stands, in Kid Mode: one display per move, played secrets before
 * available ones. Pure: returns the new state and what to show.
 */
export function secretsReducer(state: SecretsState, event: SecretMoveEvent): { state: SecretsState; show: SecretShow } {
  if (event.nudgeOpen) return { state, show: { ...NOTHING, waitForNudge: true } };

  for (const hit of event.played) {
    const record = state.records[hit.secret];
    const badge = playedBadge(hit, record);
    if (!badge) continue;
    const slots = { secret: SECRET_NAME[hit.secret] };
    if ((record?.badges ?? 0) >= BADGES_BEFORE_GLINT) {
      return {
        state: { ...state, records: saveFind(state.records, hit, event, false) },
        show: { ...NOTHING, kind: 'glint', secret: hit.secret, slots, motif: hit.motif },
      };
    }
    return {
      state: { ...state, records: saveFind(state.records, hit, event, true) },
      show: { kind: 'badge', secret: hit.secret, chime: badge.chime, lineId: badge.lineId, slots, motif: hit.motif, waitForNudge: false },
    };
  }

  const moveNumber = fullMoveNumber(event.fenBefore);
  for (const hit of event.available ?? []) {
    const slots = { secret: SECRET_NAME[hit.secret] };
    if (hit.secret === 'enPassant') {
      // rare and legal for one move only, so it always shows
      return { state, show: { ...NOTHING, kind: 'badge', secret: 'enPassant', lineId: 'secret.hidden', slots, motif: hit.motif } };
    }
    if (hit.secret === 'promotion') {
      if (state.pawnCloseShown >= PAWN_CLOSE_TIMES) continue;
      return {
        state: { ...state, pawnCloseShown: state.pawnCloseShown + 1 },
        show: { ...NOTHING, kind: 'pawn-close', secret: 'promotion', lineId: 'secret.pawn-close', slots, motif: hit.motif },
      };
    }
    if (TACTICS.has(hit.secret)) {
      const last = state.lastFacedownMove;
      // a smaller move number than the last one means a new game began
      if (last !== null && moveNumber >= last && moveNumber - last < FACEDOWN_EVERY) continue;
      return {
        state: { ...state, lastFacedownMove: moveNumber },
        show: { ...NOTHING, kind: 'facedown', secret: hit.secret, slots: {}, motif: hit.motif, tapLineId: TAP_LINE[hit.secret] },
      };
    }
  }
  return { state, show: NOTHING };
}
