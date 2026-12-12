// Practice progress (DESIGN.md 8.4, 9.4): a tier per type, the pool of positions from his own games,
// the ready list, and the five positions of the next set. Pure: each function returns a new record and
// leaves its input alone. Progress is never shown to him.
import starterData from '../data/practice-starter.json';
import { mulberry32 } from '../chess/rng';
import type { Rng } from '../chess/rng';
import { isSquare, tryLoad } from '../chess/rules';
import type { Square } from '../chess/types';
import { ownGamePosition, ownId, positionId } from './generate';
import { PRACTICE_TYPES, SAVE_FAMILY, TIERS } from './types';
import type { NudgeSample, PoolEntry, PracticePosition, PracticeRecord, PracticeType, Tier, TypeProgress } from './types';

/** Results kept per type. */
export const RESULTS_KEPT = 5;
/** Right on the first try this often in the last 5 moves up a tier. */
export const UP_AFTER = 4;
/** Needing help this often in the last 3 moves down a tier. */
export const DOWN_AFTER = 2;
export const DOWN_WINDOW = 3;
export const SET_SIZE = 5;
export const POOL_MAX = 20;
/** An own-game position leaves the pool after this many first-try solves, each in a different set. */
export const OWN_SOLVES_TO_LEAVE = 2;
/** The worker keeps this many positions ready and refills when fewer than READY_LOW are left. */
export const READY_TARGET = 10;
export const READY_LOW = 5;

/** The 30 engine-checked positions built by scripts/build-practice.ts: one per type per tier. */
export const STARTER: readonly PracticePosition[] = parsePositions(starterData);

export function emptyRecord(): PracticeRecord {
  return { tiers: {}, pool: [], ready: [] };
}

export function tierOf(record: PracticeRecord, type: PracticeType): Tier {
  return clampTier(record.tiers[type]?.tier);
}

// ---------------------------------------------------------------- results and tiers

export interface PracticeResult {
  position: Pick<PracticePosition, 'id' | 'type' | 'fromOwnGame'>;
  /** right with the first answer */
  firstTry: boolean;
  /** needed help: the attack line showed (2 or more tries that did not work) */
  help: boolean;
}

/**
 * Records one finished position. Own-game positions only count toward leaving the pool. Every other
 * result goes into its type's last 5: 4 of 5 right on the first try moves the type up a tier, help on
 * 2 of the last 3 moves it down, and either change starts the count again.
 */
export function recordResult(record: PracticeRecord, result: PracticeResult): PracticeRecord {
  const { position, firstTry } = result;
  if (position.fromOwnGame) return recordOwn(record, position.id, firstTry);
  const prev = record.tiers[position.type];
  const tier = tierOf(record, position.type);
  const last = [...(prev?.last ?? []), firstTry].slice(-RESULTS_KEPT);
  const help = [...helpOf(prev), result.help && !firstTry].slice(-RESULTS_KEPT);
  let next: TypeProgress = { tier, last, help };
  if (count(last) >= UP_AFTER && tier < 5) next = { tier: tier + 1, last: [], help: [] };
  else if (count(help.slice(-DOWN_WINDOW)) >= DOWN_AFTER && tier > 1) next = { tier: tier - 1, last: [], help: [] };
  return { ...record, tiers: { ...record.tiers, [position.type]: next } };
}

function recordOwn(record: PracticeRecord, id: string, firstTry: boolean): PracticeRecord {
  if (!firstTry) return record;
  const pool = record.pool.flatMap((entry) => {
    if (ownId(entry) !== id) return [entry];
    const solved = entry.solvedFirstTry + 1;
    return solved >= OWN_SOLVES_TO_LEAVE ? [] : [{ ...entry, solvedFirstTry: solved }];
  });
  return { ...record, pool };
}

/** `help` lined up with `last`. A record saved without it counts every miss as help. */
function helpOf(p: TypeProgress | undefined): boolean[] {
  if (!p) return [];
  return Array.isArray(p.help) && p.help.length === p.last.length ? p.help : p.last.map((ok) => !ok);
}

// ---------------------------------------------------------------- his own games

/**
 * Adds a nudge to the pool (DESIGN.md 8.1 saves one per nudge). Skips a repeat and a nudge that cannot
 * become a fair Save or Find the safe square position. Keeps the newest 20.
 */
export function addToPool(record: PracticeRecord, nudge: NudgeSample): PracticeRecord {
  const id = ownId(nudge);
  if (record.pool.some((e) => ownId(e) === id) || !ownGamePosition(nudge)) return record;
  const entry: PoolEntry = { fenBefore: nudge.fenBefore, move: nudge.move, victim: nudge.victim, solvedFirstTry: 0 };
  return { ...record, pool: [...record.pool, entry].slice(-POOL_MAX) };
}

// ---------------------------------------------------------------- sets

export type SlotRole = 'easier' | 'current' | 'own';

export interface SetSlot {
  type: PracticeType;
  tier: Tier;
  role: SlotRole;
  /** role 'own': the position from his game, ready to show with the line practice.own */
  position?: PracticePosition;
}

/** The types a set draws its current-tier positions from (Spot opens every set instead). */
const SET_TYPES: readonly PracticeType[] = PRACTICE_TYPES.filter((t) => t !== 'spot');

/**
 * The five slots of the next set, in the order to show them. It opens with Spot one tier below its
 * own (the easier one: a gentle start, and the shortest answer, a tap). Then three different types at
 * their current tier, easiest first. Last comes a position from his own games when the pool has a
 * usable one, otherwise a fourth type at its current tier.
 */
export function planSet(record: PracticeRecord, seed: number): SetSlot[] {
  const rng = mulberry32(seed);
  const own = pickOwn(record.pool, rng);
  const types = shuffle([...SET_TYPES], rng)
    .slice(0, own ? SET_SIZE - 2 : SET_SIZE - 1)
    .sort((a, b) => PRACTICE_TYPES.indexOf(a) - PRACTICE_TYPES.indexOf(b));
  const slots: SetSlot[] = [{ type: 'spot', tier: easier(tierOf(record, 'spot')), role: 'easier' }];
  for (const type of types) slots.push({ type, tier: tierOf(record, type), role: 'current' });
  if (own) slots.push({ type: own.type, tier: own.tier, role: 'own', position: own });
  return slots;
}

function pickOwn(pool: readonly PoolEntry[], rng: Rng): PracticePosition | null {
  for (const entry of shuffle([...pool], rng)) {
    const position = ownGamePosition(entry);
    if (position) return position;
  }
  return null;
}

/**
 * The best candidate for a slot: the same type (Spot, Save and Spot and save stand in for each other)
 * at the slot's tier, else the nearest tier, lower before higher. A position he saw recently counts
 * as one tier and a half further away. Candidates earlier in the list win ties, so pass ready
 * positions before the starter set.
 */
export function pickPosition(
  slot: Pick<SetSlot, 'type' | 'tier'>,
  candidates: readonly PracticePosition[],
  recentFens: readonly string[] = [],
): PracticePosition | null {
  const recent = new Set(recentFens);
  let best: PracticePosition | null = null;
  let bestCost = Infinity;
  for (const p of candidates) {
    if (p.fromOwnGame || !(p.type === slot.type || (inSaveFamily(p.type) && inSaveFamily(slot.type)))) continue;
    const d = p.tier - slot.tier;
    const cost = (p.type === slot.type ? 0 : 1) + (d < 0 ? -d * 10 : d * 15) + (recent.has(p.fen) ? 15 : 0);
    if (cost < bestCost) {
      best = p;
      bestCost = cost;
    }
  }
  return best ? asType(best, slot.type) : null;
}

/** A save-family position asked as another save-family type. Other types come back unchanged. */
export function asType(position: PracticePosition, type: PracticeType): PracticePosition {
  if (position.type === type || !inSaveFamily(position.type) || !inSaveFamily(type)) return position;
  const out: PracticePosition = { id: '', fen: position.fen, type, tier: position.tier, inDanger: [...position.inDanger] };
  if (type === 'save' && position.inDanger[0]) out.piece = position.inDanger[0];
  out.id = positionId(out);
  return out;
}

export interface BuiltSet {
  /** five positions in the order to show them */
  positions: PracticePosition[];
  /** the record with the ready positions this set used taken out */
  record: PracticeRecord;
}

/**
 * The next set, drawn from the ready list first and the starter set second, never the same board
 * twice in one set. Pass the FENs of the last set or two as `recentFens` to avoid repeats.
 */
export function buildSet(record: PracticeRecord, seed: number, recentFens: readonly string[] = []): BuiltSet {
  const ready = readyPositions(record);
  const used = new Set<string>();
  const positions: PracticePosition[] = [];
  for (const slot of planSet(record, seed)) {
    const pick = slot.position ?? pickPosition(slot, [...ready, ...STARTER].filter((p) => !used.has(p.fen)), recentFens);
    if (!pick) continue;
    used.add(pick.fen);
    positions.push(pick);
  }
  const keep = record.ready.filter((text) => {
    const p = decodePosition(text);
    return p !== null && !used.has(p.fen);
  });
  return { positions, record: { ...record, ready: keep } };
}

// ---------------------------------------------------------------- the ready list

export function encodePosition(position: PracticePosition): string {
  return JSON.stringify(position);
}

/** A ready-list entry back to a position; null for anything malformed. */
export function decodePosition(text: string): PracticePosition | null {
  try {
    return parsePosition(JSON.parse(text));
  } catch {
    return null;
  }
}

export function readyPositions(record: PracticeRecord): PracticePosition[] {
  return record.ready.map(decodePosition).filter((p): p is PracticePosition => p !== null);
}

/** Adds an engine-checked position to the ready list (newest last, at most READY_TARGET, no repeats). */
export function addReady(record: PracticeRecord, position: PracticePosition): PracticeRecord {
  const others = record.ready.filter((text) => decodePosition(text)?.fen !== position.fen);
  return { ...record, ready: [...others, encodePosition(position)].slice(-READY_TARGET) };
}

export function needsRefill(record: PracticeRecord): boolean {
  return readyPositions(record).length < READY_LOW;
}

/**
 * What to ask the generator for when the ready list runs low: first each type at the tier the next
 * set wants and the list lacks, then the same wants again, up to READY_TARGET positions in all.
 */
export function refillTargets(record: PracticeRecord): { type: PracticeType; tier: Tier }[] {
  const ready = readyPositions(record);
  if (ready.length >= READY_LOW) return [];
  const wanted = PRACTICE_TYPES.map((type) => ({
    type,
    tier: type === 'spot' ? easier(tierOf(record, 'spot')) : tierOf(record, type),
  }));
  const missing = wanted.filter((w) => !ready.some((p) => p.type === w.type && p.tier === w.tier));
  const order = [...missing, ...wanted];
  const out: { type: PracticeType; tier: Tier }[] = [];
  for (let i = 0; ready.length + out.length < READY_TARGET; i++) out.push(order[i % order.length]);
  return out;
}

// ---------------------------------------------------------------- saved data

/** A saved practice value (localStorage, so anything) made into a valid record. */
export function normalizeRecord(value: unknown): PracticeRecord {
  const v = isObject(value) ? value : {};
  const tiers: Record<string, TypeProgress> = {};
  if (isObject(v.tiers)) {
    for (const type of PRACTICE_TYPES) {
      const t = v.tiers[type];
      if (!isObject(t)) continue;
      const last = booleans(t.last).slice(-RESULTS_KEPT);
      const help = booleans(t.help).slice(-RESULTS_KEPT);
      tiers[type] = { tier: clampTier(t.tier), last, ...(help.length === last.length ? { help } : {}) };
    }
  }
  const pool: PoolEntry[] = [];
  for (const e of Array.isArray(v.pool) ? v.pool : []) {
    if (!isObject(e) || typeof e.fenBefore !== 'string' || typeof e.move !== 'string' || typeof e.victim !== 'string') continue;
    const solved = typeof e.solvedFirstTry === 'number' && Number.isFinite(e.solvedFirstTry) ? e.solvedFirstTry : 0;
    pool.push({ fenBefore: e.fenBefore, move: e.move, victim: e.victim, solvedFirstTry: solved });
  }
  const ready = (Array.isArray(v.ready) ? v.ready : []).filter((s): s is string => typeof s === 'string' && decodePosition(s) !== null);
  return { tiers, pool: pool.slice(-POOL_MAX), ready: ready.slice(-READY_TARGET) };
}

/** A list of positions from JSON (the starter file). Malformed entries are dropped. */
export function parsePositions(value: unknown): PracticePosition[] {
  return (Array.isArray(value) ? value : []).map(parsePosition).filter((p): p is PracticePosition => p !== null);
}

/** One position from JSON, keeping only known fields; null when anything is malformed or the FEN does not load. */
export function parsePosition(value: unknown): PracticePosition | null {
  if (!isObject(value)) return null;
  const { id, fen, type, tier, inDanger, piece, shownMove, answerSafe, fromOwnGame } = value;
  if (typeof id !== 'string' || typeof fen !== 'string' || !tryLoad(fen)) return null;
  if (!PRACTICE_TYPES.includes(type as PracticeType) || !TIERS.includes(tier as Tier)) return null;
  if (!Array.isArray(inDanger)) return null;
  const danger: Square[] = [];
  for (const s of inDanger) {
    if (typeof s !== 'string' || !isSquare(s)) return null;
    danger.push(s);
  }
  const out: PracticePosition = { id, fen, type: type as PracticeType, tier: tier as Tier, inDanger: danger };
  if (piece !== undefined) {
    if (typeof piece !== 'string' || !isSquare(piece)) return null;
    out.piece = piece;
  }
  if (shownMove !== undefined) {
    if (!isObject(shownMove)) return null;
    const { from, to } = shownMove;
    if (typeof from !== 'string' || typeof to !== 'string' || !isSquare(from) || !isSquare(to)) return null;
    out.shownMove = { from, to };
  }
  if (answerSafe !== undefined) {
    if (typeof answerSafe !== 'boolean') return null;
    out.answerSafe = answerSafe;
  }
  if (fromOwnGame !== undefined) {
    if (typeof fromOwnGame !== 'boolean') return null;
    out.fromOwnGame = fromOwnGame;
  }
  return out;
}

// ---------------------------------------------------------------- small helpers

function inSaveFamily(type: PracticeType): boolean {
  return SAVE_FAMILY.includes(type);
}

function easier(tier: Tier): Tier {
  return Math.max(1, tier - 1) as Tier;
}

function clampTier(value: unknown): Tier {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 1;
  return Math.min(5, Math.max(1, n)) as Tier;
}

function count(flags: readonly boolean[]): number {
  return flags.filter(Boolean).length;
}

function booleans(value: unknown): boolean[] {
  return Array.isArray(value) ? value.filter((b): b is boolean => typeof b === 'boolean') : [];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
