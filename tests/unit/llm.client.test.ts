import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CALLS_KEY,
  CALLS_PER_HOUR,
  askModel,
  callsThisHour,
  defaultModel,
  isSetUp,
  testConnection,
} from '../../src/coach/llm/client';
import { resetBuiltinAvailability } from '../../src/coach/llm/builtin';
import type { LlmReply, LlmRequest, LlmSettings } from '../../src/coach/llm/types';

const request: LlmRequest = {
  question: 'Is my knight safe?',
  facts: { plan: { lineId: 'safe.free', ask: false }, facts: [{ id: 'danger-g5' }] },
  draft: 'Your knight is in danger. The queen can take it for free.',
  mode: 'kid',
  history: [],
  allowed: { squares: [], pieces: ['knight', 'queen'], moves: [] },
  factIds: ['danger-g5'],
};

const GOOD: LlmReply = { say: 'Your knight is in danger. The queen can take it.', show: ['danger-g5'] };
const custom: LlmSettings = { provider: 'custom', url: 'https://proxy.example/v1' };
const openai: LlmSettings = { provider: 'openai', key: 'sk-test' };

function storage() {
  const map = new Map<string, string>();
  return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
}

const completion = (reply: unknown) =>
  new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(reply) } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const responsesApi = (reply: unknown) =>
  new Response(
    JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reply) }] }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

/** A fetch that answers after `ms`, or rejects like a real fetch when aborted first. */
function slowFetch(ms: number, answer: () => Response, honourAbort = true) {
  const signals: AbortSignal[] = [];
  const fetch = vi.fn((_url: string, init: RequestInit) => {
    const signal = init.signal as AbortSignal;
    signals.push(signal);
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(answer()), ms);
      if (honourAbort) {
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }
    });
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, signals };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('provider none', () => {
  it('makes no request at all and gives no reply', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const store = storage();
    await expect(askModel(request, { provider: 'none' }, { storage: store })).resolves.toBeNull();
    await expect(askModel(request, { provider: 'none', key: 'leftover-key' }, { storage: store })).resolves.toBeNull();
    await expect(testConnection({ provider: 'none' }, { storage: store })).resolves.toEqual({
      ok: false,
      reason: 'not-set-up',
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(callsThisHour({ storage: store })).toBe(0);
  });

  it('also makes no request when a provider lacks its key or address', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(askModel(request, { provider: 'openai' }, { storage: storage() })).resolves.toBeNull();
    await expect(askModel(request, { provider: 'custom', key: 'k' }, { storage: storage() })).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(isSetUp({ provider: 'gemini', key: ' ' })).toBe(false);
    expect(isSetUp({ provider: 'custom', url: 'https://p.example' })).toBe(true);
    expect(isSetUp({ provider: 'nonsense' as LlmSettings['provider'], key: 'k' })).toBe(false);
  });
});

describe('the hourly limit', () => {
  it('allows 40 calls an hour, then none until the hour has passed', async () => {
    const fetch = vi.fn(async () => completion(GOOD));
    vi.stubGlobal('fetch', fetch);
    const store = storage();
    let clock = 1_000_000;
    const now = () => clock;
    for (let i = 0; i < CALLS_PER_HOUR; i += 1) {
      await expect(askModel(request, custom, { storage: store, now })).resolves.toEqual(GOOD);
      clock += 60_000;
    }
    expect(callsThisHour({ storage: store, now })).toBe(40);
    await expect(askModel(request, custom, { storage: store, now })).resolves.toBeNull();
    await expect(testConnection(custom, { storage: store, now })).resolves.toEqual({ ok: false, reason: 'limit' });
    expect(fetch).toHaveBeenCalledTimes(40);
    expect(JSON.parse(store.map.get(CALLS_KEY)!)).toHaveLength(40);

    // The first call leaves the hour 3 600 000 ms after it was made.
    clock = 1_000_000 + 3_600_000;
    expect(callsThisHour({ storage: store, now })).toBe(39);
    await expect(askModel(request, custom, { storage: store, now })).resolves.toEqual(GOOD);
    expect(fetch).toHaveBeenCalledTimes(41);
  });

  it('counts a call that fails or is rejected by a check', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const store = storage();
    await askModel(request, custom, { storage: store });
    expect(callsThisHour({ storage: store })).toBe(1);
  });
});

describe('time limits', () => {
  it('drops the call at 2000 ms in Kid Mode and aborts the request', async () => {
    vi.useFakeTimers();
    const { signals } = slowFetch(10_000, () => responsesApi(GOOD));
    let result: LlmReply | null | undefined;
    void askModel(request, openai, { storage: storage() }).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(1999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBeNull();
    expect(signals[0].aborted).toBe(true);
  });

  it('gives Grown-Up Mode 4000 ms', async () => {
    vi.useFakeTimers();
    slowFetch(3000, () => responsesApi({ say: 'The knight is attacked once and defended once.', show: [] }));
    const grown = askModel({ ...request, mode: 'grownup' }, openai, { storage: storage() });
    await vi.advanceTimersByTimeAsync(3000);
    await expect(grown).resolves.toEqual({ say: 'The knight is attacked once and defended once.', show: [] });

    slowFetch(3000, () => responsesApi(GOOD));
    const kidCall = askModel(request, openai, { storage: storage() });
    await vi.advanceTimersByTimeAsync(3000);
    await expect(kidCall).resolves.toBeNull();
  });

  it('drops a late reply even when the provider ignores the abort', async () => {
    vi.useFakeTimers();
    slowFetch(2500, () => responsesApi(GOOD), false);
    let result: LlmReply | null | undefined;
    void askModel(request, openai, { storage: storage() }).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(2000);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(result).toBeNull();
  });

  it('stops at once when the caller aborts', async () => {
    vi.useFakeTimers();
    const { signals } = slowFetch(10_000, () => responsesApi(GOOD));
    const controller = new AbortController();
    let result: LlmReply | null | undefined;
    void askModel(request, openai, { storage: storage(), signal: controller.signal }).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBeNull();
    expect(signals[0].aborted).toBe(true);
  });
});

describe('every reply runs through the checks (E25)', () => {
  it('drops a reply that names a square not in the facts, and keeps a valid one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => completion({ say: 'The queen on d8 can take your knight.', show: [] })));
    await expect(askModel(request, custom, { storage: storage() })).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => completion({ say: 'Your knight is safe.', show: ['nope'] })));
    await expect(askModel(request, custom, { storage: storage() })).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => completion(GOOD)));
    await expect(askModel(request, custom, { storage: storage() })).resolves.toEqual(GOOD);
  });
});

describe('the Test button', () => {
  it('reports success with the time taken', async () => {
    vi.useFakeTimers();
    slowFetch(800, () => responsesApi({ say: 'The knight on c3 is defended.', show: ['guard'] }));
    const result = testConnection(openai, { storage: storage() });
    await vi.advanceTimersByTimeAsync(800);
    await expect(result).resolves.toEqual({ ok: true, ms: 800 });
  });

  it('names the failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":{}}', { status: 401 })));
    await expect(testConnection(openai, { storage: storage() })).resolves.toEqual({ ok: false, reason: 'key' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":{}}', { status: 404 })));
    await expect(testConnection(openai, { storage: storage() })).resolves.toEqual({ ok: false, reason: 'model' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":{}}', { status: 429 })));
    await expect(testConnection(openai, { storage: storage() })).resolves.toEqual({ ok: false, reason: 'busy' });
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(testConnection(openai, { storage: storage() })).resolves.toEqual({ ok: false, reason: 'network' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No.' }] }] })),
      ),
    );
    await expect(testConnection(openai, { storage: storage() })).resolves.toEqual({ ok: false, reason: 'refused' });
  });

  it('gives up after 15 s', async () => {
    vi.useFakeTimers();
    slowFetch(60_000, () => responsesApi(GOOD));
    const result = testConnection(openai, { storage: storage() });
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(result).resolves.toEqual({ ok: false, reason: 'timeout' });
  });
});

describe('defaults shown in the model field', () => {
  it('names each provider’s default model', () => {
    expect(defaultModel('builtin')).toBe('gpt-6-luna');
    expect(defaultModel('anthropic')).toBe('claude-opus-5-5');
    expect(defaultModel('openai')).toBe('gpt-6.1-terra');
    expect(defaultModel('gemini')).toBe('gemini-3.5-flash-lite');
    expect(defaultModel('custom')).toBe('');
    expect(defaultModel('none')).toBe('');
  });
});

describe('built-in server proxy', () => {
  it('calls /api/coach with no browser key and falls back cleanly on 503', async () => {
    resetBuiltinAvailability();
    expect(isSetUp({ provider: 'builtin' })).toBe(true);
    const fetchOk = vi.fn(async () => new Response(JSON.stringify({ text: JSON.stringify(GOOD) }), { status: 200 }));
    vi.stubGlobal('fetch', fetchOk);
    await expect(askModel(request, { provider: 'builtin' }, { storage: storage() })).resolves.toEqual(GOOD);
    expect(fetchOk).toHaveBeenCalledWith('/api/coach', expect.objectContaining({ method: 'POST' }));

    const fetch503 = vi.fn(async () => new Response('{"error":"not-configured"}', { status: 503 }));
    vi.stubGlobal('fetch', fetch503);
    await expect(askModel(request, { provider: 'builtin' }, { storage: storage() })).resolves.toBeNull();
    // Subsequent calls skip network once 503 marks server proxy unavailable for the session.
    await expect(askModel(request, { provider: 'builtin' }, { storage: storage() })).resolves.toBeNull();
    expect(fetch503).toHaveBeenCalledTimes(1);
    resetBuiltinAvailability();
  });
});
