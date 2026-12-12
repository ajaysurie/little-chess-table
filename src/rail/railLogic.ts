// Pure rules behind the rail: shelf spacing, how the coach card grows, the question tiles, the captured
// piles, the move list, opening names, the whisper bar's score and the Ask button's tap or hold.
// No React and no DOM, so all of it is unit tested.
import type { Color, PieceSymbol } from '../chess/types';
import type { Mode } from '../coach/types';
import type { Rect } from '../layout/computeLayout';

// ---------- opponents (DESIGN.md 8.2) ----------

export type Level = 1 | 2 | 3 | 4 | 5 | 6;
export const LEVELS: readonly Level[] = [1, 2, 3, 4, 5, 6];

export interface OpponentInfo {
  name: string;
  /** short label in speech/tiles */
  shortName: string;
  /** strength label shown in the picker */
  subtitle: string;
  /** pips on the token (1 to 6) */
  pips: number;
}

export const OPPONENTS: Readonly<Record<Level, OpponentInfo>> = {
  1: { name: 'Level 1', shortName: 'Level 1', subtitle: 'Starter', pips: 1 },
  2: { name: 'Level 2', shortName: 'Level 2', subtitle: 'Easy', pips: 2 },
  3: { name: 'Level 3', shortName: 'Level 3', subtitle: 'Medium', pips: 3 },
  4: { name: 'Level 4', shortName: 'Level 4', subtitle: '1500 Elo', pips: 4 },
  5: { name: 'Level 5', shortName: 'Level 5', subtitle: '1900 Elo', pips: 5 },
  6: { name: 'Level 6', shortName: 'Level 6', subtitle: 'Max', pips: 6 },
};

/** Domino pips: 1 centre, 2 diagonal, 3 diagonal + centre, 4 corners, 5 corners + centre, 6 two columns of three. */
export function pipOffsets(pips: number): [number, number][] {
  switch (pips) {
    case 1:
      return [[0, 0]];
    case 2:
      return [
        [-1, -1],
        [1, 1],
      ];
    case 3:
      return [
        [-1, -1],
        [0, 0],
        [1, 1],
      ];
    case 4:
      return [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ];
    case 5:
      return [
        [-1, -1],
        [1, -1],
        [0, 0],
        [-1, 1],
        [1, 1],
      ];
    case 6:
      return [
        [-0.85, -1.1],
        [0.85, -1.1],
        [-0.85, 0],
        [0.85, 0],
        [-0.85, 1.1],
        [0.85, 1.1],
      ];
    default:
      return [];
  }
}

// ---------- touch spacing (DESIGN.md 2.3) ----------

/** every control a child uses is at least this big, with at least KID_GAP between neighbours */
export const KID_MIN = 60;
export const KID_GAP = 12;
export const SHELF_BUTTON = 62;

export interface ShelfSlots {
  size: number;
  slots: Rect[];
}

/**
 * Where the four shelf buttons go. The spec's 62px buttons spread over the rail when they fit with at
 * least 12 between them. A narrow rail (268 on the iPad Air) cannot hold four 62s 12 apart, so the
 * buttons step down to 60 and the row widens evenly past the rail edges, never closer than `minLeft`
 * (12 from the board) or past `maxRight` (16 from the screen edge).
 */
export function shelfSlots(row: Rect, minLeft: number, maxRight: number, count = 4): ShelfSlots {
  const at = (size: number, left: number, gap: number): ShelfSlots => ({
    size,
    slots: Array.from({ length: count }, (_, i) => ({
      x: Math.round(left + i * (size + gap)),
      y: Math.round(row.y + (row.height - size) / 2),
      width: size,
      height: size,
    })),
  });
  const span = (size: number) => count * size + (count - 1) * KID_GAP;
  for (let size = SHELF_BUTTON; size >= KID_MIN; size--) {
    if (span(size) <= row.width) return at(size, row.x, (row.width - count * size) / (count - 1));
  }
  const centre = row.x + row.width / 2;
  for (let size = SHELF_BUTTON; size >= KID_MIN; size--) {
    const left = centre - span(size) / 2;
    if (left >= minLeft && left + span(size) <= maxRight) return at(size, left, KID_GAP);
  }
  const s = KID_MIN;
  const left = Math.max(minLeft, Math.min(centre - span(s) / 2, maxRight - span(s)));
  if (left + span(s) <= maxRight) return at(s, left, KID_GAP);
  // too narrow for the rule: spread what fits
  const lo = Math.min(row.x, minLeft);
  const width = Math.max(row.width, maxRight - lo);
  return at(s, lo, Math.max(0, (width - count * s) / (count - 1)));
}

// ---------- the coach card (DESIGN.md 2.2, 3.5, 3.7) ----------

export interface CardSizeInput {
  /** the owl area at rest (196, or 140 on a short rail) */
  restOwl: number;
  owlShrunk: number;
  /** height of the line block under the owl (line, follow-up, kings); 0 at rest */
  body: number;
  /** the room the card may take without pushing into the quiet zone's content */
  maxHeight: number;
  /** the most it may ever take: up to the opponent row */
  hardMax: number;
}

/** The card's owl area and total height. Clamped to maxHeight so it never collides with open quiet-zone items. */
export function cardSize(o: CardSizeInput): { owl: number; height: number } {
  if (o.body <= 0) return { owl: o.restOwl, height: o.restOwl };
  const owl = o.restOwl + o.body <= o.maxHeight ? o.restOwl : Math.min(o.restOwl, o.owlShrunk);
  const limit = Math.min(o.hardMax, Math.max(owl, o.maxHeight));
  return { owl, height: Math.min(Math.max(limit, owl), owl + o.body) };
}

// ---------- question tiles (DESIGN.md 7.2) ----------

/** The same ids as the coach's tiles (coach/intents.ts `Tile`). */
export type TileId = 'safe' | 'hint' | 'why' | 'take' | 'best' | 'threat' | 'position';
export type TileIcon = 'shield-tick' | 'bulb' | 'path' | 'target' | 'look';

export interface TileSpec {
  id: TileId;
  label: string;
  icon: TileIcon;
  disabled: boolean;
}

export interface TileContext {
  /** names the piece in "Is my knight safe?" (selected, or just moved) */
  piece?: PieceSymbol | null;
  /** short opponent name: "Why did Cub go there?" */
  opponentShortName: string;
  /** level 5: the opponent is Ollie, so the question is "Why did you go there?" */
  opponentIsOllie?: boolean;
  /** the why tile is off until the opponent has moved */
  opponentHasMoved: boolean;
}

const PIECE_WORD: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export function tilesFor(mode: Mode, ctx: TileContext): TileSpec[] {
  const noWhy = !ctx.opponentHasMoved;
  if (mode === 'grownup') {
    return [
      { id: 'best', label: 'Best move?', icon: 'bulb', disabled: false },
      { id: 'why', label: 'Explain move', icon: 'path', disabled: noWhy },
      { id: 'threat', label: 'Any threats?', icon: 'target', disabled: false },
      { id: 'position', label: 'Explain position', icon: 'look', disabled: false },
    ];
  }
  const who = ctx.opponentShortName || 'Black';
  return [
    { id: 'hint', label: 'What do I do now?', icon: 'bulb', disabled: false },
    { id: 'why', label: `Explain ${who}'s move`, icon: 'path', disabled: noWhy },
    { id: 'safe', label: ctx.piece ? `Is my ${PIECE_WORD[ctx.piece]} safe?` : 'Is my piece safe?', icon: 'shield-tick', disabled: false },
  ];
}

export const TILE_HEIGHT = 82;

export interface TileGrid {
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  gap: number;
  /** total height of the tiles */
  height: number;
}

/**
 * Landscape: 2-column grid (with 3 tiles, tile 0 spans full width as the hero action).
 * Portrait: one horizontal row of all tiles, between 60 and 82 tall.
 */
export function tileGrid(arrangement: 'grid' | 'row', width: number, room = TILE_HEIGHT, count = 4): TileGrid {
  const gap = KID_GAP;
  if (arrangement === 'grid') {
    const tileWidth = Math.floor((width - gap) / 2);
    const rows = count <= 2 ? 1 : 2;
    return { columns: 2, rows, tileWidth, tileHeight: TILE_HEIGHT, gap, height: rows * TILE_HEIGHT + (rows - 1) * gap };
  }
  const cols = Math.max(1, count);
  const tileHeight = Math.max(KID_MIN, Math.min(TILE_HEIGHT, Math.floor(room)));
  return { columns: cols, rows: 1, tileWidth: Math.floor((width - (cols - 1) * gap) / cols), tileHeight, gap, height: tileHeight };
}

// ---------- captured pieces (DESIGN.md 2.1) ----------

/** colour + piece letter, the same as the board's PieceCode ('wp', 'bq', ...) */
export type CapturedCode = `${Color}${PieceSymbol}`;

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ORDER: Record<PieceSymbol, number> = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };

export interface CapturedItem {
  code: CapturedCode;
  /** stable while captures only append: the code and its count so far, so only new pieces animate */
  key: string;
}

/** The pile in display order: pawns, knights, bishops, rooks, queens; each piece with a stable key. */
export function capturedPile(codes: readonly CapturedCode[]): CapturedItem[] {
  const seen = new Map<string, number>();
  const items = codes.map((code) => {
    const n = seen.get(code) ?? 0;
    seen.set(code, n + 1);
    return { code, key: `${code}${n}` };
  });
  return items.sort((a, b) => ORDER[a.code[1] as PieceSymbol] - ORDER[b.code[1] as PieceSymbol] || a.key.localeCompare(b.key));
}

/** Points the player is ahead by from captures alone (negative: behind). */
export function capturedDifference(byPlayer: readonly CapturedCode[], byOpponent: readonly CapturedCode[]): number {
  const sum = (list: readonly CapturedCode[]) => list.reduce((s, c) => s + VALUE[c[1] as PieceSymbol], 0);
  return sum(byPlayer) - sum(byOpponent);
}

// ---------- move list and opening (DESIGN.md 8.6) ----------

export interface MoveEntry {
  san: string;
  /** confirmed tactic names on this move (Grown-Up Mode): fork, pin, skewer... */
  tags?: readonly string[];
}

export interface MoveCell {
  /** index in the moves list */
  ply: number;
  san: string;
  tags: readonly string[];
}

export interface MovePair {
  number: number;
  white: MoveCell | null;
  black: MoveCell | null;
}

/** Moves grouped by number: "1. e4 e5". A game that starts with Black to move opens with "1... e5". */
export function movePairs(moves: readonly MoveEntry[], startMove = 1, blackFirst = false): MovePair[] {
  const pairs: MovePair[] = [];
  let i = 0;
  let number = startMove;
  if (blackFirst && moves.length) {
    pairs.push({ number, white: null, black: { ply: 0, san: moves[0].san, tags: moves[0].tags ?? [] } });
    i = 1;
    number++;
  }
  for (; i < moves.length; i += 2, number++) {
    const w = moves[i];
    const b = moves[i + 1];
    pairs.push({
      number,
      white: { ply: i, san: w.san, tags: w.tags ?? [] },
      black: b ? { ply: i + 1, san: b.san, tags: b.tags ?? [] } : null,
    });
  }
  return pairs;
}

/** "Italian Game: Giuoco Pianissimo" -> family "Italian Game", variation "Giuoco Pianissimo". */
export function splitOpening(name: string): { family: string; variation: string | null } {
  const at = name.indexOf(':');
  if (at < 0) return { family: name.trim(), variation: null };
  const variation = name.slice(at + 1).trim();
  return { family: name.slice(0, at).trim(), variation: variation || null };
}

/** The whisper bar's tag: the score in pawns to one decimal from the player's side ("+0.3"), or a mate. */
export function scoreText(cp: number, mate?: number | null): string {
  if (mate) return `${mate > 0 ? '+' : '−'}M${Math.abs(mate)}`;
  const pawns = Math.round(cp / 10) / 10;
  if (pawns === 0) return '0.0';
  return `${pawns > 0 ? '+' : '−'}${Math.abs(pawns).toFixed(1)}`;
}

/** The player's share for the whisper bar: (W + D / 2) / 1000, clamped to 0..1. */
export function shareFromWdl(wdl: readonly [number, number, number]): number {
  const [w, d] = wdl;
  return Math.max(0, Math.min(1, (w + d / 2) / 1000));
}

// ---------- the Ask button: tap or hold (DESIGN.md 7.2) ----------

export type TapHoldPhase = { kind: 'idle' } | { kind: 'pressing'; since: number } | { kind: 'holding'; since: number };
export type TapHoldEvent = { type: 'down' | 'up' | 'cancel' | 'time'; now: number };
export type TapHoldOutput = 'tap' | 'hold-start' | 'hold-end' | null;

export interface TapHoldConfig {
  /** a press this long becomes a hold */
  holdMs: number;
  /** listening stops by itself after this long */
  maxHoldMs: number;
  /** without a ready microphone a hold is the same as a tap */
  micReady: boolean;
}

export const TAP_HOLD: Omit<TapHoldConfig, 'micReady'> = { holdMs: 300, maxHoldMs: 8000 };

/** One step of the tap-or-hold machine. Tap opens tiles, hold talks; the two never mix. */
export function tapHold(phase: TapHoldPhase, ev: TapHoldEvent, cfg: TapHoldConfig): [TapHoldPhase, TapHoldOutput] {
  const idle: TapHoldPhase = { kind: 'idle' };
  switch (phase.kind) {
    case 'idle':
      return ev.type === 'down' ? [{ kind: 'pressing', since: ev.now }, null] : [phase, null];
    case 'pressing':
      if (ev.type === 'up') return [idle, 'tap'];
      if (ev.type === 'cancel') return [idle, null];
      if (ev.type === 'time' && cfg.micReady && ev.now - phase.since >= cfg.holdMs) return [{ kind: 'holding', since: phase.since }, 'hold-start'];
      return [phase, null];
    case 'holding':
      if (ev.type === 'up' || ev.type === 'cancel') return [idle, 'hold-end'];
      if (ev.type === 'time' && ev.now - phase.since >= cfg.maxHoldMs) return [idle, 'hold-end'];
      return [phase, null];
  }
}

/**
 * Sentences of a coach line, for the read-along highlight. A sentence ends at . ! or ? followed by a
 * space or the end, so "+0.3" and "12...Bg4" stay whole.
 */
export function sentencesOf(line: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of line.matchAll(/[.!?]+["'”’)\]]*(?=\s|$)/g)) {
    const end = (m.index ?? 0) + m[0].length;
    const s = line.slice(start, end).trim();
    if (s) out.push(s);
    start = end;
  }
  const rest = line.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

// ---------- the portrait card body (DESIGN.md 2.2) ----------

export interface PortraitBodyPlan {
  /** the line's words step aside (Ollie still says them) */
  hideLine: boolean;
  /** the quiet content also takes the captured row along the card's top edge */
  useCapturedRow: boolean;
  /** Grown-Up "Ask anything" fits */
  showField: boolean;
}

/**
 * Plans the portrait card body. Never hides a real answer (when `keepLine` is true);
 * only drops the prompt line when tiles are open and vertical room is tight.
 */
export function portraitBodyPlan(
  content: number,
  field: number,
  lineH: number,
  regionH: number,
  capturedRowH: number,
  keepLine = false,
): PortraitBodyPlan {
  if (content <= 0) return { hideLine: false, useCapturedRow: false, showField: false };
  const options: PortraitBodyPlan[] = keepLine
    ? [
        { hideLine: false, useCapturedRow: false, showField: field > 0 },
        { hideLine: false, useCapturedRow: true, showField: field > 0 },
        { hideLine: false, useCapturedRow: false, showField: false },
        { hideLine: false, useCapturedRow: true, showField: false },
      ]
    : [
        { hideLine: false, useCapturedRow: false, showField: field > 0 },
        { hideLine: true, useCapturedRow: false, showField: field > 0 },
        { hideLine: false, useCapturedRow: true, showField: field > 0 },
        { hideLine: true, useCapturedRow: true, showField: field > 0 },
        { hideLine: true, useCapturedRow: false, showField: false },
        { hideLine: true, useCapturedRow: true, showField: false },
      ];
  for (const o of options) {
    const room = regionH + (o.useCapturedRow ? capturedRowH : 0) - (o.hideLine ? 0 : lineH);
    if (room >= content + (o.showField ? field : 0)) return o;
  }
  return options[options.length - 1];
}
