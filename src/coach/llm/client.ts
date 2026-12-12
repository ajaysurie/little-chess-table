// The one door to a language model (DESIGN.md 7.8). Off unless a grown-up picks a provider. With provider
// 'none' nothing leaves the iPad. A model gets 2 s in Kid Mode and 4 s in Grown-Up Mode; a late reply is
// dropped. At most 40 calls an hour. Every reply passes the five checks or is thrown away. The caller speaks
// the offline line whenever this returns null, and fills {name} in a reply itself.
import type { Mode } from '../types';
import { ANTHROPIC_DEFAULT_MODEL, callAnthropic } from './anthropic';
import { BUILTIN_DEFAULT_MODEL, callBuiltin } from './builtin';
import { acceptReply } from './checks';
import { callCustom } from './custom';
import { GEMINI_DEFAULT_MODEL, callGemini } from './gemini';
import { OPENAI_DEFAULT_MODEL, callOpenAI } from './openai';
import { LlmCallError } from './types';
import type { LlmCall, LlmFailure, LlmProvider, LlmReply, LlmRequest, LlmSettings } from './types';

export const CALLS_PER_HOUR = 40;
export const CALLS_KEY = 'sct.llm.calls';
export const TIME_LIMIT_MS: Readonly<Record<Mode, number>> = { kid: 2000, grownup: 4000 };
/** The Test button waits longer: it reports whether the provider works, and how fast. */
export const TEST_TIME_LIMIT_MS = 15_000;
const HOUR_MS = 3_600_000;

/** The two calls of the Storage interface this module needs (localStorage fits). */
export interface CallStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AskOptions {
  /** the mode whose time limit applies; defaults to request.mode */
  mode?: Mode;
  /** clock for the hourly limit; defaults to Date.now */
  now?: () => number;
  /** where the hourly count lives; defaults to localStorage, or memory when that is unavailable */
  storage?: CallStorage;
  /** aborting drops the call at once, for example when Ask Coach is pressed again */
  signal?: AbortSignal;
}

export type TestResult = { ok: true; ms: number } | { ok: false; reason: LlmFailure };

type LiveProvider = Exclude<LlmProvider, 'none'>;

const CALLS: Record<LiveProvider, LlmCall> = {
  builtin: callBuiltin,
  anthropic: callAnthropic,
  openai: callOpenAI,
  gemini: callGemini,
  custom: callCustom,
};

/** The model a provider uses when the field is left empty (shown in the editable field). */
export function defaultModel(provider: LlmProvider): string {
  if (provider === 'builtin') return BUILTIN_DEFAULT_MODEL;
  if (provider === 'anthropic') return ANTHROPIC_DEFAULT_MODEL;
  if (provider === 'openai') return OPENAI_DEFAULT_MODEL;
  if (provider === 'gemini') return GEMINI_DEFAULT_MODEL;
  return '';
}

/** True when the settings can make a call: built-in proxy, or a provider plus its key/URL. */
export function isSetUp(settings: LlmSettings): settings is LlmSettings & { provider: LiveProvider } {
  if (!Object.hasOwn(CALLS, settings.provider)) return false;
  if (settings.provider === 'builtin') return true;
  if (settings.provider === 'custom') return Boolean(settings.url?.trim());
  return Boolean(settings.key?.trim());
}

/** Calls made in the last hour, for the corner. */
export function callsThisHour(opts: Pick<AskOptions, 'now' | 'storage'> = {}): number {
  return recentCalls(opts.storage ?? defaultStorage(), (opts.now ?? Date.now)()).length;
}

/**
 * Asks the chosen provider to reword the offline answer, or to answer a free question. Resolves to a reply
 * that passed every check, or null: provider 'none' (no request is made), not set up, over the hourly limit,
 * too slow, aborted, refused, failed, or rejected by a check. Never throws.
 */
export async function askModel(
  request: LlmRequest,
  settings: LlmSettings,
  opts: AskOptions = {},
): Promise<LlmReply | null> {
  try {
    if (!isSetUp(settings) || opts.signal?.aborted) return null;
    if (!takeCall(opts.storage ?? defaultStorage(), (opts.now ?? Date.now)())) return null;
    const call = CALLS[settings.provider];
    const mode = opts.mode ?? request.mode;
    const limitMs = request.tier === 'chat' ? (mode === 'kid' ? 4000 : 5500) : TIME_LIMIT_MS[mode];
    const outcome = await within((signal) => call(request, settings, signal), limitMs, opts.signal);
    return outcome.kind === 'reply' ? acceptReply(outcome.reply, request) : null;
  } catch {
    return null;
  }
}

/** The Test button: one small real call. It counts toward the hourly limit like any other call. */
export async function testConnection(
  settings: LlmSettings,
  opts: Pick<AskOptions, 'now' | 'storage'> = {},
): Promise<TestResult> {
  try {
    if (!isSetUp(settings)) return { ok: false, reason: 'not-set-up' };
    const now = opts.now ?? Date.now;
    if (!takeCall(opts.storage ?? defaultStorage(), now())) return { ok: false, reason: 'limit' };
    const call = CALLS[settings.provider];
    const started = now();
    const outcome = await within((signal) => call(TEST_REQUEST, settings, signal), TEST_TIME_LIMIT_MS);
    if (outcome.kind === 'reply') return { ok: true, ms: Math.max(0, Math.round(now() - started)) };
    if (outcome.kind === 'cutoff') return { ok: false, reason: 'timeout' };
    return { ok: false, reason: outcome.error instanceof LlmCallError ? outcome.error.reason : 'reply' };
  } catch {
    return { ok: false, reason: 'reply' };
  }
}

/** A small, fixed grown-up question for the Test button. */
const TEST_REQUEST: LlmRequest = {
  question: 'Is my knight safe?',
  facts: {
    plan: { lineId: 'safe.guarded', ask: false },
    facts: [
      { id: 'attack', text: 'The black bishop on b4 attacks the white knight on c3.' },
      { id: 'guard', text: 'The pawn on b2 protects the knight on c3.' },
    ],
  },
  draft: 'The knight on c3 is attacked and adequately defended.',
  mode: 'grownup',
  history: [],
  allowed: { squares: ['c3', 'b4', 'b2'], pieces: ['knight', 'bishop', 'pawn'], moves: [] },
  factIds: ['attack', 'guard'],
};

type Outcome = { kind: 'reply'; reply: LlmReply } | { kind: 'error'; error: unknown } | { kind: 'cutoff' };

/** Runs a call with a time limit and an optional outside abort. A reply that arrives after the cutoff is dropped. */
async function within(run: (signal: AbortSignal) => Promise<LlmReply>, ms: number, outer?: AbortSignal): Promise<Outcome> {
  const controller = new AbortController();
  let cut = (): void => {};
  const cutoff = new Promise<Outcome>((resolve) => {
    cut = () => {
      controller.abort();
      resolve({ kind: 'cutoff' });
    };
  });
  const timer = setTimeout(cut, ms);
  outer?.addEventListener('abort', cut, { once: true });
  try {
    const attempt = Promise.resolve()
      .then(() => run(controller.signal))
      .then(
        (reply): Outcome => ({ kind: 'reply', reply }),
        (error: unknown): Outcome => ({ kind: 'error', error }),
      );
    const outcome = await Promise.race([attempt, cutoff]);
    return controller.signal.aborted ? { kind: 'cutoff' } : outcome;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', cut);
  }
}

/** Records a call when the hour has room for it. */
function takeCall(storage: CallStorage, now: number): boolean {
  const calls = recentCalls(storage, now);
  if (calls.length >= CALLS_PER_HOUR) return false;
  calls.push(now);
  try {
    storage.setItem(CALLS_KEY, JSON.stringify(calls));
  } catch {
    // A storage that cannot be written was ruled out by defaultStorage; a caller's own storage is its business.
  }
  return true;
}

/** Start times of the calls in the hour before `now`. */
function recentCalls(storage: CallStorage, now: number): number[] {
  let stored: unknown;
  try {
    stored = JSON.parse(storage.getItem(CALLS_KEY) ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  return stored.filter((t): t is number => typeof t === 'number' && t > now - HOUR_MS && t <= now);
}

const memory = new Map<string, string>();
const memoryStorage: CallStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, value);
  },
};

/** localStorage when it can be read and written; memory for this session otherwise (private browsing, blocked data). */
function defaultStorage(): CallStorage {
  try {
    const storage = globalThis.localStorage;
    if (storage) {
      storage.setItem(CALLS_KEY, storage.getItem(CALLS_KEY) ?? '[]');
      return storage;
    }
  } catch {
    // fall through to memory
  }
  return memoryStorage;
}
