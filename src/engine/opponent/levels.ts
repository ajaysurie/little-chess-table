// The five opponents (DESIGN.md 8.2): names, tokens, how each one chooses its move, and its pace.
import type { Rng } from '../../chess/rng';

export type Level = 1 | 2 | 3 | 4 | 5 | 6;

export const LEVELS_IN_ORDER: readonly Level[] = [1, 2, 3, 4, 5, 6];

/** Settings of the move chooser used by levels 1 to 3. */
export interface ChooserParams {
  /** `go depth D` of the `choose` search */
  depth: number;
  /** cp. weight(m) = exp(-cost(m) / spread) * natural(m) */
  spread: number;
  /** cp. The costliest move the chooser may play */
  worst: number;
  /** chance that the level sees a capture with gain 2 or more */
  takeRate: number;
  /** opponent moves that must pass after a gift before the next one, or null for no gifts */
  giftGap: number | null;
  /** chance of playing an available mate in 1. null: no mercy (mates are always played, longer mates count) */
  mercy: number | null;
  /** natural() factor for a queen move in the first 10 moves */
  earlyQueen: number;
}

export interface LevelSpec {
  level: Level;
  name: string;
  /** what the coach calls the opponent inside a line ("Did Cub leave something open?") */
  shortName: string;
  /** pips on the token; level 5 shows the owl's face instead */
  pips: number;
  token: 'pips' | 'owl';
  /** level 5: Wise Owl is Ollie, the coach, sitting down to play, so coach lines say "I" */
  coachPlays: boolean;
  /** levels 1 to 3 */
  chooser: ChooserParams | null;
  /** levels 4 and 5: `UCI_Elo` of the `limited` search */
  elo: number | null;
  /** level 6: full-strength Stockfish with no Elo limit */
  fullStrength?: boolean;
  /** ms from the player's move landing to the opponent's piece starting to move */
  pace: { min: number; max: number };
}

/** The `choose` search (DESIGN.md 6.3): MultiPV = min(legal moves, 40), `go depth D movetime 900`. */
export const CHOOSE_MAX_LINES = 40;
export const CHOOSE_MOVETIME_MS = 900;
/** The `limited` search: 1 line, `go movetime 800`. The depth only has to be out of reach. */
export const LIMITED_MOVETIME_MS = 800;
export const FULL_MOVETIME_MS = 1000;
export const LIMITED_DEPTH = 30;

const CHOOSER_PACE = { min: 700, max: 1500 };
const LIMITED_PACE = { min: 500, max: 1000 };

export const LEVELS: Readonly<Record<Level, LevelSpec>> = {
  1: {
    level: 1,
    name: 'Level 1',
    shortName: 'Level 1',
    pips: 1,
    token: 'pips',
    coachPlays: false,
    chooser: { depth: 6, spread: 90, worst: 250, takeRate: 0.5, giftGap: 4, mercy: 0.5, earlyQueen: 1.2 },
    elo: null,
    pace: CHOOSER_PACE,
  },
  2: {
    level: 2,
    name: 'Level 2',
    shortName: 'Level 2',
    pips: 2,
    token: 'pips',
    coachPlays: false,
    chooser: { depth: 7, spread: 60, worst: 160, takeRate: 0.8, giftGap: 8, mercy: 0.8, earlyQueen: 0.8 },
    elo: null,
    pace: CHOOSER_PACE,
  },
  3: {
    level: 3,
    name: 'Level 3',
    shortName: 'Level 3',
    pips: 3,
    token: 'pips',
    coachPlays: false,
    chooser: { depth: 8, spread: 30, worst: 90, takeRate: 1, giftGap: null, mercy: null, earlyQueen: 0.8 },
    elo: null,
    pace: CHOOSER_PACE,
  },
  4: {
    level: 4,
    name: 'Level 4',
    shortName: 'Level 4',
    pips: 4,
    token: 'pips',
    coachPlays: false,
    chooser: null,
    elo: 1500,
    pace: LIMITED_PACE,
  },
  5: {
    level: 5,
    name: 'Level 5',
    shortName: 'Level 5',
    pips: 5,
    token: 'pips',
    coachPlays: false,
    chooser: null,
    elo: 1900,
    pace: LIMITED_PACE,
  },
  6: {
    level: 6,
    name: 'Level 6',
    shortName: 'Level 6',
    pips: 6,
    token: 'pips',
    coachPlays: false,
    chooser: null,
    elo: null,
    fullStrength: true,
    pace: LIMITED_PACE,
  },
};

/** Any number to a level: rounded and clamped to 1..6. */
export function toLevel(n: number): Level {
  const r = Math.round(Number.isFinite(n) ? n : 1);
  return Math.min(6, Math.max(1, r)) as Level;
}

export function levelSpec(level: number): LevelSpec {
  return LEVELS[toLevel(level)];
}

/** Keep it close (DESIGN.md 8.2) applies to levels 1 and 2 only. Points are material (pawn 1 ... queen 9). */
export const KEEP_CLOSE_BEHIND = 5;
export const KEEP_CLOSE_AHEAD = 9;

/**
 * The chooser settings for this turn, with keep it close applied. `playerLead` is the player's
 * material minus the opponent's. Behind by 5 or more: spread x 1.5, take rate - 0.2, gifts 2 moves
 * sooner. Ahead by 9 or more: no gifts, spread x 0.8. Null for levels 4 and 5.
 */
export function chooserParams(level: Level, keepItClose: boolean, playerLead: number): ChooserParams | null {
  const base = LEVELS[level].chooser;
  if (!base) return null;
  if (!keepItClose || level > 2) return { ...base };
  if (playerLead <= -KEEP_CLOSE_BEHIND) {
    return {
      ...base,
      spread: base.spread * 1.5,
      takeRate: Math.max(0, base.takeRate - 0.2),
      giftGap: base.giftGap === null ? null : Math.max(0, base.giftGap - 2),
    };
  }
  if (playerLead >= KEEP_CLOSE_AHEAD) {
    return { ...base, spread: base.spread * 0.8, giftGap: null };
  }
  return { ...base };
}

/**
 * How long the opponent waits before its piece starts moving, in ms: 700 to 1500 at levels 1 to 3,
 * 500 to 1000 at levels 4 and 5. The game waits for this or for the search, whichever ends later.
 */
export function pace(level: number, rng: Rng): number {
  const { min, max } = levelSpec(level).pace;
  return Math.round(min + rng() * (max - min));
}
