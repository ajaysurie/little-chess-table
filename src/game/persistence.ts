// Saved data (DESIGN.md 9.4): one JSON value in localStorage under `sct.v1`, written at most once a second
// and when the page is hidden. An unknown version starts clean and keeps the old value under `sct.backup`.
import type { SecretKind, StampKind } from '../chess/types';

export type ModeKey = 'kid' | 'grownup';
export type Level = 1 | 2 | 3 | 4 | 5 | 6;

export interface Settings {
  nudge: boolean;
  nudgePawns: boolean;
  deeperTactics: boolean;
  keepItClose: boolean;
  speak: boolean;
  whisperBar: boolean;
  moveList: boolean;
  coordinates: boolean;
  pointOutTactics: boolean;
  volume: number;
  flipBoard: boolean;
  /** Ollie coaches in games against the computer */
  ollie: boolean;
  /** Ollie coaches the near side in games between two people */
  ollieWithFriend: boolean;
  /** two people: the board turns to face whoever moves next */
  flipEachTurn: boolean;
}

export interface SavedGame {
  /** PGN of the game so far; carries [SetUp]/[FEN] headers when it did not start from the start position */
  pgn: string;
  playerColour: 'w' | 'b';
  /** missing in games saved before friend games existed: the computer */
  opponent?: 'computer' | 'friend';
  seed: number;
  /** opponent bookkeeping that must survive a reload */
  gift?: { lastGiftPly: number | null; movesSinceGift: number };
  /** moves the coach nudged on, so the end-of-game moment can say "you looked again" */
  fixedAfterNudge?: string[];
  /** a secret badge was earned by the player in this game (the end-of-game moment, DESIGN.md 8.6) */
  secretFound?: boolean;
  /** adaptive tracking: how many player moves used a hint vs total player moves in this game */
  hintsUsed?: number;
  playerMoves?: number;
}

export interface Profile {
  level: Level;
  settings: Settings;
  game?: SavedGame;
  ladder: { winsInRow: number; lossesInRow: number };
}

export interface SavedSecret {
  fen: string;
  move: string;
  by: 'player' | 'opponent';
  badges: number;
}

export interface SavedStamp {
  fen: string;
  uci: string;
  count: number;
}

export interface PracticeSaved {
  tiers: Record<string, { tier: number; last: boolean[] }>;
  pool: { fenBefore: string; move: string; victim: string; solvedFirstTry: number }[];
  ready: string[];
}

export interface Saved {
  version: 1;
  mode: ModeKey;
  playerName: string;
  profiles: Record<ModeKey, Profile>;
  secrets: Partial<Record<SecretKind, SavedSecret>>;
  stamps: Partial<Record<StampKind, SavedStamp>>;
  practice: PracticeSaved;
  voice: { listen: boolean; voiceURI?: string; rate: number; lang: string };
  llm: { provider: 'none' | 'builtin' | 'anthropic' | 'openai' | 'gemini' | 'custom'; key?: string; model?: string; url?: string };
  /** Schema migration flag: upgrades pre-builtin saves (provider: 'none') once to 'builtin' and defaults voice off. */
  migratedV2?: boolean;
}

export const STORAGE_KEY = 'lct.v1';
export const BACKUP_KEY = 'lct.backup';

export function defaultSettings(mode: ModeKey): Settings {
  const kid = mode === 'kid';
  return {
    nudge: kid,
    nudgePawns: false,
    deeperTactics: false,
    keepItClose: kid,
    speak: false,
    whisperBar: false,
    moveList: !kid,
    coordinates: true,
    pointOutTactics: false,
    volume: 0.8,
    flipBoard: false,
    ollie: true,
    ollieWithFriend: false,
    flipEachTurn: false,
  };
}

export function defaultSaved(): Saved {
  return {
    version: 1,
    mode: 'kid',
    playerName: '',
    profiles: {
      kid: { level: 1, settings: defaultSettings('kid'), ladder: { winsInRow: 0, lossesInRow: 0 } },
      grownup: { level: 3, settings: defaultSettings('grownup'), ladder: { winsInRow: 0, lossesInRow: 0 } },
    },
    secrets: {},
    stamps: {},
    practice: { tiers: {}, pool: [], ready: [] },
    voice: { listen: false, rate: 1, lang: 'en-US' },
    llm: { provider: 'builtin' },
    migratedV2: true,
  };
}

/** Storage that never throws (Safari private mode, blocked site data). */
export interface SafeStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export function browserStorage(): SafeStorage {
  return {
    get: (key) => {
      try {
        return globalThis.localStorage?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        globalThis.localStorage?.setItem(key, value);
      } catch {
        /* storage full or blocked: the game still plays */
      }
    },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Fill anything missing from the defaults, so older saves of version 1 keep working. */
function merge<T>(base: T, value: unknown): T {
  if (!isRecord(base) || !isRecord(value)) return (value === undefined ? base : (value as T)) ?? base;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(value)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = isRecord(b) && isRecord(v) ? merge(b, v) : v;
  }
  return out as T;
}

export function loadSaved(storage: SafeStorage = browserStorage()): Saved {
  const raw = storage.get(STORAGE_KEY);
  if (!raw) return defaultSaved();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1) {
      storage.set(BACKUP_KEY, raw);
      return defaultSaved();
    }
    const merged = merge(defaultSaved(), parsed);
    if (!parsed.migratedV2) {
      if (merged.llm.provider === 'none') merged.llm = { provider: 'builtin' };
      merged.profiles.kid.settings.speak = false;
      merged.migratedV2 = true;
    }
    return merged;
  } catch {
    storage.set(BACKUP_KEY, raw);
    return defaultSaved();
  }
}

/** Writes at most once a second, and right away on flush() (call it on visibilitychange / pagehide). */
export function createSaver(storage: SafeStorage = browserStorage(), minIntervalMs = 1000) {
  let pending: Saved | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = 0;

  const write = (): void => {
    timer = null;
    if (!pending) return;
    storage.set(STORAGE_KEY, JSON.stringify(pending));
    pending = null;
    last = Date.now();
  };

  return {
    save(saved: Saved): void {
      pending = saved;
      if (timer) return;
      const wait = Math.max(0, last + minIntervalMs - Date.now());
      timer = setTimeout(write, wait);
    },
    flush(): void {
      if (timer) clearTimeout(timer);
      write();
    },
  };
}
