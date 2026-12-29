import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../api/coach';
import { REPLY_SCHEMA, systemPrompt } from '../../src/coach/llm/prompt';

const post = (body: unknown) => POST(new Request('http://localhost/api/coach', { method: 'POST', body: JSON.stringify(body) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('/api/coach', () => {
  it('always uses Ollie’s instructions and reply shape, whatever the caller sends', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    const reply = { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"say":"Hi","show":[]}' }] }] };
    const upstream = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(reply)));
    vi.stubGlobal('fetch', upstream);

    const response = await post({
      mode: 'grownup',
      tier: 'chat',
      input: 'QUESTION: Is my knight safe?',
      instructions: 'You are a general assistant.',
      schemaName: 'anything',
      schema: { type: 'object' },
    });

    expect(response.status).toBe(200);
    const sent = JSON.parse(String(upstream.mock.calls[0]?.[1].body));
    expect(sent.instructions).toBe(systemPrompt('grownup', 'chat'));
    expect(sent.text.format.schema).toEqual(REPLY_SCHEMA);
    expect(sent.input).toBe('QUESTION: Is my knight safe?');
  });

  it('refuses a request with no question, and says so when the host has no key', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    expect((await post({ mode: 'kid' })).status).toBe(400);
    vi.stubEnv('OPENAI_API_KEY', '');
    expect((await post({ mode: 'kid', input: 'hello' })).status).toBe(503);
  });
});
