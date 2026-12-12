// Types for the optional language model (DESIGN.md 7.8), plus the small plumbing every adapter shares.
// Off by default: the offline coach never needs any of this.
import type { Mode } from '../types';

export type LlmProvider = 'none' | 'builtin' | 'anthropic' | 'openai' | 'gemini' | 'custom';

/** What the Grown-Up corner stores under `llm` in `sct.v1` (DESIGN.md 9.4). */
export interface LlmSettings {
  provider: LlmProvider;
  /** sent only to the chosen provider */
  key?: string;
  /** empty means the provider's default model */
  model?: string;
  /** custom provider only: an OpenAI-compatible base URL or full chat-completions URL */
  url?: string;
}

/** One earlier question and the answer the coach gave. */
export interface LlmTurn {
  q: string;
  a: string;
}

/** The names the reply may use, built from the facts. Anything else in `say` fails check 2. */
export interface LlmAllowed {
  /** squares like 'e4' (always empty for the player: squares are never named to him) */
  squares: string[];
  /** piece names like 'knight' (single-letter symbols like 'n' are accepted too) */
  pieces: string[];
  /** moves in SAN ('Nf3', 'O-O') or UCI ('g1f3') */
  moves: string[];
}

export interface LlmRequest {
  /** the question as text: a tile's words, a matched voice question, or typed text */
  question: string;
  /**
   * The position facts and the plan, as sent to the model under FACTS. Must survive JSON.stringify.
   * Put the plan under `plan` (the prompt reads FACTS.plan.ask) and give every fact the model may
   * point at an `id` that is listed in `factIds`.
   */
  facts: object;
  /** the offline line, already correct; the model may only reword it */
  draft: string;
  mode: Mode;
  /** the last question and answer pairs, oldest first; only the last 3 are sent */
  history: LlmTurn[];
  allowed: LlmAllowed;
  /** ids the model may list in `show`; the app draws their marks */
  factIds: string[];
  /** 'tile' uses the fast model (gpt-6-luna); 'chat' uses the stronger conversational model (gpt-6.1-terra). */
  tier?: 'tile' | 'chat';
  /** When teaching a specific concept, the real chess term that should stay in the reply. */
  conceptTerm?: string;
}

/** The JSON a model must return. `say` may contain `{name}`, which the app fills in. */
export interface LlmReply {
  say: string;
  show: string[];
}

/** One adapter per provider. Resolves null on any error, refusal or unparseable reply; never throws. */
export type LlmAdapter = (request: LlmRequest, settings: LlmSettings, signal: AbortSignal) => Promise<LlmReply | null>;

/** Why a provider call produced no reply. Adapters report it to `testConnection`; the child never sees it. */
export type LlmFailure =
  | 'not-set-up'
  | 'limit'
  | 'key'
  | 'model'
  | 'busy'
  | 'provider'
  | 'network'
  | 'timeout'
  | 'refused'
  | 'reply';

/** A provider call that failed, with the reason. Thrown inside adapters only, never out of them. */
export class LlmCallError extends Error {
  readonly reason: LlmFailure;
  constructor(reason: LlmFailure) {
    super(reason);
    this.name = 'LlmCallError';
    this.reason = reason;
  }
}

/** Maps an HTTP status from any provider to a failure reason. */
export function failureForStatus(status: number): LlmFailure {
  if (status === 401 || status === 403) return 'key';
  if (status === 400 || status === 404 || status === 422) return 'model';
  if (status === 408) return 'timeout';
  if (status === 429) return 'busy';
  return 'provider';
}

/** A provider call that reports why it failed by throwing an LlmCallError. Used by `testConnection`. */
export type LlmCall = (request: LlmRequest, settings: LlmSettings, signal: AbortSignal) => Promise<LlmReply>;

/** The adapter interface over a call: any failure becomes null. */
export function toAdapter(call: LlmCall): LlmAdapter {
  return async (request, settings, signal) => {
    try {
      return await call(request, settings, signal);
    } catch {
      return null;
    }
  };
}

/** POSTs JSON and returns the parsed JSON body. Throws LlmCallError with the reason on any failure. */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    throw new LlmCallError(signal.aborted ? 'timeout' : 'network');
  }
  if (!response.ok) throw new LlmCallError(failureForStatus(response.status));
  try {
    return await response.json();
  } catch {
    throw new LlmCallError(signal.aborted ? 'timeout' : 'reply');
  }
}

/** Reads a record field without trusting the shape of a provider's JSON. */
export function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** Reads an array field; anything else reads as empty. */
export function list(value: unknown, key: string): unknown[] {
  const found = field(value, key);
  return Array.isArray(found) ? found : [];
}
