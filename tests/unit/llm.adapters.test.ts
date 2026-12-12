import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askAnthropic, callAnthropic } from '../../src/coach/llm/anthropic';
import { askCustom, chatCompletionsUrl } from '../../src/coach/llm/custom';
import { askGemini } from '../../src/coach/llm/gemini';
import { askOpenAI, openaiEffort } from '../../src/coach/llm/openai';
import { REPLY_SCHEMA, systemPrompt, userMessage } from '../../src/coach/llm/prompt';
import type { LlmRequest, LlmSettings } from '../../src/coach/llm/types';

interface Captured {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

function stubFetch(respond: () => Response): Captured[] {
  const calls: Captured[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? '{}')) });
      return respond();
    }),
  );
  return calls;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const REPLY = { say: 'Your knight is in danger. The queen can take it.', show: ['danger-g5'] };

const request: LlmRequest = {
  question: 'Is my knight safe?',
  facts: { plan: { lineId: 'safe.free', ask: false }, facts: [{ id: 'danger-g5', piece: 'knight' }] },
  draft: 'Your knight is in danger. The queen can take it for free.',
  mode: 'kid',
  history: [
    { q: 'one', a: 'first answer' },
    { q: 'two', a: 'second answer' },
    { q: 'three', a: 'third answer' },
    { q: 'four', a: 'fourth answer' },
  ],
  allowed: { squares: [], pieces: ['knight', 'queen'], moves: [] },
  factIds: ['danger-g5'],
};

const signal = () => new AbortController().signal;

beforeEach(() => {
  // The SDK reads these from process.env when they exist; the browser has no process.env.
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS']) {
    vi.stubEnv(name, '');
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('prompt', () => {
  it('names Ollie on the first line and uses the child or adult insert', () => {
    const child = systemPrompt('kid');
    expect(child.split('\n')[0]).toBe(
      'You are Ollie, a calm chess teacher (a little wooden owl). You are talking to a 6-year-old who knows how the pieces move.',
    );
    expect(child).toContain('At most 2 sentences and 24 words. At most 12 words in a sentence.');
    expect(child).toContain('Do not name squares.');
    const adult = systemPrompt('grownup');
    expect(adult).toContain('You are talking to an adult beginner.');
    expect(adult).toContain('At most 4 sentences. Use notation and the proper term, with a short gloss the first time.');
    expect(adult).not.toContain('Do not name squares.');
    expect(adult.trim().split('\n').at(-1)).toBe('Reply with JSON only: {"say": "...", "show": ["fact ids"]}');
  });

  it('sends the question, FACTS with allowed and factIds, the draft, and only the last 3 turns', () => {
    const text = userMessage(request);
    expect(text).toContain('QUESTION: Is my knight safe?');
    expect(text).toContain('DRAFT: Your knight is in danger. The queen can take it for free.');
    const facts = JSON.parse(/FACTS: (.*)/.exec(text)![1]);
    expect(facts).toMatchObject({
      plan: { ask: false },
      allowed: request.allowed,
      factIds: ['danger-g5'],
    });
    expect(text).not.toContain('first answer');
    expect(text).toContain('Q: two\nA: second answer');
    expect(text).toContain('Q: four\nA: fourth answer');
  });
});

describe('Anthropic adapter (real SDK, fetch mocked)', () => {
  const settings: LlmSettings = { provider: 'anthropic', key: 'test-key' };
  const message = (overrides: Record<string, unknown> = {}) => ({
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: JSON.stringify(REPLY) },
    ],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 20 },
    ...overrides,
  });

  it('sends the skill defaults with the key, and reads the text block by type', async () => {
    const calls = stubFetch(() => json(message()));
    await expect(askAnthropic(request, settings, signal())).resolves.toEqual(REPLY);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    // SDK 1.20 sends the API key as a Bearer token.
    expect(call.headers.get('authorization')).toBe('Bearer test-key');
    expect(call.headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    expect(call.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(call.body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema' } },
      messages: [{ role: 'user', content: userMessage(request) }],
    });
    expect(call.body.system).toBe(systemPrompt('kid'));
    const format = (call.body.output_config as { format: { schema: Record<string, unknown> } }).format;
    expect(format.schema).toMatchObject({ required: ['say', 'show'], additionalProperties: false });
    for (const forbidden of ['temperature', 'top_p', 'top_k', 'thinking', 'betas']) {
      expect(call.body).not.toHaveProperty(forbidden);
    }
  });

  it('uses the model the grown-up typed', async () => {
    const calls = stubFetch(() => json(message()));
    await askAnthropic(request, { ...settings, model: ' claude-haiku-5-5 ' }, signal());
    expect(calls[0].body.model).toBe('claude-haiku-5-5');
  });

  it('treats a refusal, an error status or an unparseable reply as no reply', async () => {
    stubFetch(() => json(message({ content: [], stop_reason: 'refusal' })));
    await expect(askAnthropic(request, settings, signal())).resolves.toBeNull();
    stubFetch(() => json({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } }, 401));
    await expect(callAnthropic(request, settings, signal())).rejects.toMatchObject({ reason: 'key' });
    await expect(askAnthropic(request, settings, signal())).resolves.toBeNull();
    stubFetch(() => json(message({ content: [{ type: 'text', text: '{"say": "cut off' }], stop_reason: 'max_tokens' })));
    await expect(askAnthropic(request, settings, signal())).resolves.toBeNull();
  });

  it('makes no request without a key', async () => {
    const calls = stubFetch(() => json(message()));
    await expect(askAnthropic(request, { provider: 'anthropic', key: '  ' }, signal())).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('OpenAI adapter', () => {
  const settings: LlmSettings = { provider: 'openai', key: 'sk-test' };
  const response = (content: unknown[], status = 'completed') => ({
    id: 'resp_1',
    object: 'response',
    status,
    output: [
      { type: 'reasoning', id: 'rs_1', summary: [] },
      { type: 'message', id: 'msg_1', role: 'assistant', content },
    ],
  });

  it('posts a strict JSON-schema request to the Responses API', async () => {
    const calls = stubFetch(() => json(response([{ type: 'output_text', text: JSON.stringify(REPLY) }])));
    await expect(askOpenAI(request, settings, signal())).resolves.toEqual(REPLY);
    const [call] = calls;
    expect(call.url).toBe('https://api.openai.com/v1/responses');
    expect(call.headers.get('authorization')).toBe('Bearer sk-test');
    expect(call.headers.get('content-type')).toBe('application/json');
    expect(call.body).toEqual({
      model: 'gpt-6.1-terra',
      instructions: systemPrompt('kid'),
      input: userMessage(request),
      text: { format: { type: 'json_schema', name: 'coach_reply', strict: true, schema: REPLY_SCHEMA } },
      reasoning: { effort: 'none' },
      max_output_tokens: 2000,
      store: false,
    });
  });

  it("uses the lowest effort the chosen model accepts", () => {
    expect(openaiEffort('gpt-6.1-terra')).toBe('none');
    expect(openaiEffort('gpt-6-luna')).toBe('none');
    expect(openaiEffort('gpt-6.2-astra')).toBe('low');
    expect(openaiEffort('gpt-6.2-sol')).toBe('low');
  });

  it('treats a refusal, an unfinished response or an error status as no reply', async () => {
    stubFetch(() => json(response([{ type: 'refusal', refusal: 'I cannot help with that.' }])));
    await expect(askOpenAI(request, settings, signal())).resolves.toBeNull();
    stubFetch(() => json(response([{ type: 'output_text', text: '{"say":' }], 'incomplete')));
    await expect(askOpenAI(request, settings, signal())).resolves.toBeNull();
    stubFetch(() => json({ error: { message: 'Incorrect API key' } }, 401));
    await expect(askOpenAI(request, settings, signal())).resolves.toBeNull();
  });
});

describe('Gemini adapter', () => {
  const settings: LlmSettings = { provider: 'gemini', key: 'gm-test' };

  it('posts a JSON-schema request to the Interactions API and reads the model_output steps', async () => {
    const calls = stubFetch(() =>
      json({
        id: 'int_1',
        status: 'completed',
        steps: [
          { type: 'thought', summary: [] },
          { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(REPLY) }] },
        ],
      }),
    );
    await expect(askGemini(request, { ...settings, model: 'gemini-3.8-flash' }, signal())).resolves.toEqual(REPLY);
    const [call] = calls;
    expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(call.headers.get('x-goog-api-key')).toBe('gm-test');
    expect(call.body).toEqual({
      model: 'gemini-3.8-flash',
      system_instruction: systemPrompt('kid'),
      input: userMessage(request),
      response_format: { type: 'text', mime_type: 'application/json', schema: REPLY_SCHEMA },
      generation_config: { max_output_tokens: 2000 },
      store: false,
    });
  });

  it('defaults to Gemini 3.5 Flash-Lite and drops an unfinished or blocked interaction', async () => {
    const calls = stubFetch(() => json({ id: 'int_2', status: 'incomplete', steps: [] }));
    await expect(askGemini(request, settings, signal())).resolves.toBeNull();
    expect(calls[0].body.model).toBe('gemini-3.5-flash-lite');
    stubFetch(() => json({ error: { code: 400, message: 'safety' } }, 400));
    await expect(askGemini(request, settings, signal())).resolves.toBeNull();
  });
});

describe('Custom address adapter', () => {
  it('normalises the address to a chat-completions URL', () => {
    expect(chatCompletionsUrl('https://proxy.example/v1')).toBe('https://proxy.example/v1/chat/completions');
    expect(chatCompletionsUrl('https://proxy.example/v1/')).toBe('https://proxy.example/v1/chat/completions');
    expect(chatCompletionsUrl('http://localhost:11434/v1/chat/completions')).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
    expect(chatCompletionsUrl('proxy.example')).toBeNull();
    expect(chatCompletionsUrl('ftp://proxy.example/v1')).toBeNull();
    expect(chatCompletionsUrl('')).toBeNull();
  });

  it('posts an OpenAI-compatible chat request, with the key and model only when set', async () => {
    const completion = { choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(REPLY) } }] };
    let calls = stubFetch(() => json(completion));
    await expect(askCustom(request, { provider: 'custom', url: 'https://proxy.example/v1' }, signal())).resolves.toEqual(
      REPLY,
    );
    expect(calls[0].url).toBe('https://proxy.example/v1/chat/completions');
    expect(calls[0].headers.get('authorization')).toBeNull();
    expect(calls[0].body).toEqual({
      messages: [
        { role: 'system', content: systemPrompt('kid') },
        { role: 'user', content: userMessage(request) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'coach_reply', strict: true, schema: REPLY_SCHEMA } },
    });

    calls = stubFetch(() => json(completion));
    await askCustom(request, { provider: 'custom', url: 'https://proxy.example/v1', key: 'k', model: 'family-coach' }, signal());
    expect(calls[0].headers.get('authorization')).toBe('Bearer k');
    expect(calls[0].body.model).toBe('family-coach');
  });

  it('treats a refusal or a cut-off reply as no reply, and makes no request without a URL', async () => {
    stubFetch(() => json({ choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'No.' } }] }));
    await expect(askCustom(request, { provider: 'custom', url: 'https://p.example' }, signal())).resolves.toBeNull();
    stubFetch(() => json({ choices: [{ finish_reason: 'length', message: { content: '{"say":"Your' } }] }));
    await expect(askCustom(request, { provider: 'custom', url: 'https://p.example' }, signal())).resolves.toBeNull();
    const calls = stubFetch(() => json({}));
    await expect(askCustom(request, { provider: 'custom' }, signal())).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });
});
