// Layout math (DESIGN.md 2.2). Pure: viewport in, every rectangle the screen needs out.
// All values are CSS pixels. Safe-area insets only ever widen the outer margins.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export type LayoutMode = 'landscape' | 'portrait';

export interface LayoutRegions {
  /** On phones the mode button shares the second row with the shelf. */
  modeButton?: Rect;
  /** level token, name, status word */
  opponentRow: Rect;
  /** landscape: the spare height between the opponent row and the resting card (tiles, badge,
   *  opponent picker, opening name, move list). Portrait: the card body above the Ask button. */
  quietZone: Rect;
  /** where the secret badge rises. Landscape: top of the quiet zone. Portrait: over the middle of the top strip */
  badge: Rect;
  /** the coach card at rest. Landscape: the owl area only; it grows upward to `cardGrowth.minTop` */
  card: Rect;
  /** the owl window inside the card */
  cardOwl: Rect;
  /** where the coach line goes. Landscape: under the owl once the card has grown (height 0 at rest) */
  cardLine: Rect;
  /** the Ask Coach button */
  ask: Rect;
  /** the nudge's two prompt buttons. Landscape: Ask button plus the shelf space. Portrait: the Ask button's place */
  prompt: Rect;
  /** the four shelf buttons as one row */
  shelf: Rect;
  /** each shelf button: Take back, Practice, Secrets, New game */
  shelfButtons: Rect[];
  /** the 20px label row under the shelf. null when labels are hidden (portrait, compact) */
  shelfLabels: Rect | null;
  /** pieces the opponent took: top half of the captured column, or the 26px row under the opponent name */
  capturedOpponent: Rect;
  /** pieces the player took: bottom half of the captured column, or the 26px row inside the card's top edge */
  capturedPlayer: Rect;
  /** Grown-Up whisper bar: 7 wide, 13 left of the frame, as tall as the squares */
  whisperBar: Rect;
  /** the 34px knob disc and its 48px hit area */
  knob: Rect;
  knobHit: Rect;
}

export interface Layout {
  mode: LayoutMode;
  /** below 600px wide: frame 10, two-row top strip, no shelf labels */
  compact: boolean;
  viewport: { width: number; height: number };
  insets: Insets;
  /** one square */
  S: number;
  /** board with frame */
  B: number;
  frame: number;
  /** the board frame, B x B */
  board: Rect;
  /** the 8 x 8 field inside the frame */
  field: Rect;
  /** landscape: the whole rail. Portrait: the top strip */
  rail: Rect;
  regions: LayoutRegions;
  /** the landscape card grows upward from `bottom` (bottom-anchored) but never above `minTop` */
  cardGrowth: { bottom: number; minTop: number; owl: number; owlShrunk: number };
}

/** landscape when vw / vh >= 1.05 */
export const LANDSCAPE_RATIO = 1.05;
const MIN_SQUARE = 16;

// landscape
const CAPTURED_W = 64;
const CAPTURED_GAP = 12;
const RAIL_GAP = 24;
const RAIL_MIN = 268;
const RAIL_MAX = 340;
const OPPONENT_ROW = 56;
const OWL_AREA = 196;
const OWL_AREA_SHRUNK = 140;
const CARD_ASK_GAP = 16;
const ASK_H = 76;
const ASK_SHELF_GAP = 20;
const SHELF_BUTTON = 62;
const SHELF_LABELS = 20;

// portrait
const TOP_STRIP = 92;
const TOP_STRIP_COMPACT = 112;
const PORTRAIT_GAP = 16;
const PORTRAIT_CARD_MIN = 212;
const PORTRAIT_CARD_MAX = 292;
const PORTRAIT_OWL = 220;
const PORTRAIT_ASK_H = 68;
const CAPTURED_ROW = 24;

// knob: 34 visible, 48 hit area, 16 from the right, 14 from the top
const KNOB = 34;
const KNOB_HIT = 48;

/** Absolute-position style for a rect: `<div style={rectStyle(r)} />`. */
export function rectStyle(r: Rect): { left: number; top: number; width: number; height: number } {
  return { left: r.x, top: r.y, width: r.width, height: r.height };
}

function rect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width: Math.max(0, width), height: Math.max(0, height) };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function knobRects(vw: number, insets: Insets): { knob: Rect; knobHit: Rect } {
  const x = vw - insets.right - 16 - KNOB;
  const y = insets.top + 14;
  const pad = (KNOB_HIT - KNOB) / 2;
  return { knob: rect(x, y, KNOB, KNOB), knobHit: rect(x - pad, y - pad, KNOB_HIT, KNOB_HIT) };
}

export function computeLayout(vw: number, vh: number, insets: Insets = NO_INSETS): Layout {
  return vw / vh >= LANDSCAPE_RATIO ? landscape(vw, vh, insets) : portrait(vw, vh, insets);
}

function landscape(vw: number, vh: number, insets: Insets): Layout {
  const compact = vw < 600;
  const frame = compact ? 10 : 22;
  const mTop = Math.max(20, insets.top);
  const mBottom = Math.max(20, insets.bottom);
  const mLeft = Math.max(20, insets.left);
  const mRight = Math.max(20, insets.right);

  // spec: S = min(120, floor((min(vh - 40, vw - 408) - 2 * frame) / 8)), 408 = 96 + 24 + 268 + 20
  const groupLeft = mLeft + CAPTURED_W + CAPTURED_GAP;
  const availH = vh - mTop - mBottom;
  const availW = vw - groupLeft - RAIL_GAP - RAIL_MIN - mRight;
  const S = Math.max(MIN_SQUARE, Math.min(120, Math.floor((Math.min(availH, availW) - 2 * frame) / 8)));
  const B = 8 * S + 2 * frame;

  let boardX = groupLeft;
  const boardY = mTop + Math.floor((availH - B) / 2);
  let railX = boardX + B + RAIL_GAP;
  const railW = clamp(vw - railX - mRight, RAIL_MIN, RAIL_MAX);
  // spare width beyond the rail's right margin: shift the whole group right by half of it
  const spare = vw - mRight - (railX + railW);
  if (spare > 0) {
    const shift = Math.floor(spare / 2);
    boardX += shift;
    railX += shift;
  }

  const board = rect(boardX, boardY, B, B);
  const field = rect(boardX + frame, boardY + frame, 8 * S, 8 * S);
  const railTop = boardY;
  const railBottom = boardY + B;

  const labelsH = compact ? 0 : SHELF_LABELS;
  const shelfLabels = compact ? null : rect(railX, railBottom - labelsH, railW, labelsH);
  const shelf = rect(railX, railBottom - labelsH - SHELF_BUTTON, railW, SHELF_BUTTON);
  const ask = rect(railX, shelf.y - ASK_SHELF_GAP - ASK_H, railW, ASK_H);
  const cardBottom = ask.y - CARD_ASK_GAP;
  const opponentRow = rect(railX, railTop, railW, OPPONENT_ROW);
  const minTop = opponentRow.y + OPPONENT_ROW;
  // the owl area shrinks to 140 when the rail is too short to hold it
  const owl = cardBottom - OWL_AREA >= minTop ? OWL_AREA : OWL_AREA_SHRUNK;
  const card = rect(railX, Math.max(minTop, cardBottom - owl), railW, Math.min(owl, cardBottom - minTop));
  const quietZone = rect(railX, minTop, railW, card.y - minTop);

  const shelfButtons: Rect[] = [];
  const step = (railW - SHELF_BUTTON) / 3;
  for (let i = 0; i < 4; i++) shelfButtons.push(rect(Math.round(railX + i * step), shelf.y, SHELF_BUTTON, SHELF_BUTTON));

  const capturedX = boardX - CAPTURED_GAP - CAPTURED_W;
  const half = Math.floor(B / 2);

  return {
    mode: 'landscape',
    compact,
    viewport: { width: vw, height: vh },
    insets,
    S,
    B,
    frame,
    board,
    field,
    rail: rect(railX, railTop, railW, B),
    regions: {
      opponentRow,
      quietZone,
      badge: rect(railX, minTop + 8, railW, 88),
      card,
      cardOwl: rect(railX, card.y, railW, card.height),
      cardLine: rect(railX, cardBottom, railW, 0),
      ask,
      prompt: rect(railX, ask.y, railW, railBottom - ask.y),
      shelf,
      shelfButtons,
      shelfLabels,
      capturedOpponent: rect(capturedX, boardY, CAPTURED_W, half),
      capturedPlayer: rect(capturedX, boardY + half, CAPTURED_W, B - half),
      whisperBar: rect(boardX - 13, field.y, 7, field.height),
      ...knobRects(vw, insets),
    },
    cardGrowth: { bottom: cardBottom, minTop, owl: OWL_AREA, owlShrunk: OWL_AREA_SHRUNK },
  };
}

function portrait(vw: number, vh: number, insets: Insets): Layout {
  const compact = vw < 600;
  const frame = compact ? 10 : 20;
  const strip = compact ? TOP_STRIP_COMPACT : TOP_STRIP;
  const mLeft = Math.max(16, insets.left);
  const mRight = Math.max(16, insets.right);
  const mBottom = Math.max(compact ? 14 : 20, insets.bottom);
  const gapBelowBoard = compact ? 10 : PORTRAIT_GAP;
  const minCard = compact ? 220 : PORTRAIT_CARD_MIN;

  // Reserve the card and safe margins before rounding down to whole-pixel squares.
  const availW = vw - mLeft - mRight;
  const availH = vh - insets.top - strip - gapBelowBoard - minCard - mBottom;
  const S = Math.max(MIN_SQUARE, Math.floor((Math.min(availW, availH) - 2 * frame) / 8));
  const B = 8 * S + 2 * frame;
  const boardX = mLeft + Math.floor((availW - B) / 2);
  const boardY = insets.top + strip;

  const board = rect(boardX, boardY, B, B);
  const field = rect(boardX + frame, boardY + frame, 8 * S, 8 * S);
  // Short phones still get the full available width for text and touch targets.
  const cardY = boardY + B + gapBelowBoard;
  const card = rect(compact ? mLeft : boardX, cardY, compact ? availW : B, Math.min(compact ? 320 : PORTRAIT_CARD_MAX, vh - mBottom - cardY));

  const { knob, knobHit } = knobRects(vw, insets);

  // On phones the opponent and settings share row one, mode and the shelf share row two.
  // Leave 84px for "Grown-up" and four gaps, narrowing gaps last on the smallest screens.
  const modeWidth = 84;
  const button = compact ? clamp(Math.floor((availW - modeWidth) / 4) - 9, 44, 48) : SHELF_BUTTON;
  const gap = compact ? clamp(Math.floor((availW - modeWidth - 4 * button) / 4), 6, 18) : 18;
  const shelfW = 4 * button + 3 * gap;
  const shelfRight = compact ? vw - mRight : knob.x - 12;
  const shelfY = insets.top + (compact ? 80 - button / 2 : Math.round((strip - button) / 2));
  const shelf = rect(shelfRight - shelfW, shelfY, shelfW, button);
  const modeButton = compact ? rect(mLeft, shelfY, Math.min(110, shelf.x - gap - mLeft), button) : undefined;
  const shelfButtons: Rect[] = [];
  for (let i = 0; i < 4; i++) shelfButtons.push(rect(shelf.x + i * (button + gap), shelfY, button, button));

  const rowY = insets.top + 6;
  const opponentRow = compact
    ? rect(mLeft, rowY, Math.min(216, knobHit.x - mLeft - 68), 46)
    : rect(boardX, rowY, shelf.x - 12 - boardX, OPPONENT_ROW);
  const nameX = boardX + OPPONENT_ROW + 14;
  const captureX = opponentRow.x + opponentRow.width + 4;
  const capturedOpponent = compact
    ? rect(captureX, rowY + 10, knobHit.x - captureX - 4, CAPTURED_ROW)
    : rect(nameX, rowY + OPPONENT_ROW + 2, shelf.x - 12 - nameX, CAPTURED_ROW);

  // card: owl window on the left, then the line and the Ask button on the right
  const owlW = Math.min(PORTRAIT_OWL, Math.round(B * 0.3));
  const bodyX = card.x + owlW;
  const bodyW = card.width - owlW;
  const ask = rect(bodyX + 4, card.y + card.height - 20 - PORTRAIT_ASK_H, bodyW - 24, PORTRAIT_ASK_H);
  const capturedPlayer = rect(bodyX + 16, card.y + 10, bodyW - 36, CAPTURED_ROW);
  const lineTop = capturedPlayer.y + CAPTURED_ROW + 6;
  const cardLine = rect(bodyX + 16, lineTop, bodyW - 36, ask.y - 8 - lineTop);

  return {
    mode: 'portrait',
    compact,
    viewport: { width: vw, height: vh },
    insets,
    S,
    B,
    frame,
    board,
    field,
    rail: rect(0, insets.top, vw, strip),
    regions: {
      opponentRow,
      modeButton,
      quietZone: cardLine,
      badge: compact
        ? rect(mLeft, insets.top + 14, Math.min(340, knobHit.x - mLeft - 8), 84)
        : rect(Math.round(vw / 2 - 170), insets.top + Math.round((strip - 84) / 2), 340, 84),
      card,
      cardOwl: rect(card.x, card.y, owlW, card.height),
      cardLine,
      ask,
      prompt: ask,
      shelf,
      shelfButtons,
      shelfLabels: null,
      capturedOpponent,
      capturedPlayer,
      whisperBar: rect(boardX - 13, field.y, 7, field.height),
      knob,
      knobHit,
    },
    cardGrowth: { bottom: card.y + card.height, minTop: card.y, owl: owlW, owlShrunk: owlW },
  };
}
