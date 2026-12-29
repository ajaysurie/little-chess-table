// Built-in server-side coach proxy for Little Chess Table.
// Calls OpenAI Responses API with gpt-6-luna (reasoning.effort: 'none') using the
// server's OPENAI_API_KEY so no secret ever lives in the browser. Returns 503 when
// OPENAI_API_KEY is unset so self-hosted static deployments fall back cleanly offline.
// The instructions and reply shape are fixed here, never taken from the request, so the endpoint can
// only be Ollie and not a free general-purpose chatbot on the host's key.
import { REPLY_SCHEMA, REPLY_SCHEMA_NAME, systemPrompt } from '../src/coach/llm/prompt.js';

const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';
const TILE_MODEL = process.env.OPENAI_COACH_MODEL?.trim() || 'gpt-6-luna';
const CHAT_MODEL = process.env.OPENAI_CHAT_MODEL?.trim() || 'gpt-6.1-terra';
const MAX_BODY_BYTES = 16_384;
const WINDOW_MS = 60 * 60_000;
const PER_IP_LIMIT = 40;
const ipHits = new Map<string, number[]>();

function clientIp(request: Request): string {
  return (
    request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function allowIp(ip: string, now = Date.now()): boolean {
  const cutoff = now - WINDOW_MS;
  const recent = (ipHits.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= PER_IP_LIMIT) {
    ipHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 500) {
    for (const [k, v] of ipHits) {
      if (!v.some((ts) => ts > cutoff)) ipHits.delete(k);
    }
  }
  return true;
}

function json(body: unknown, status: number, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
  });
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return json({ error: 'not-configured' }, 503);

  if (!allowIp(clientIp(request))) {
    return json({ error: 'busy' }, 429, { 'retry-after': '3600' });
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  if (raw.length > MAX_BODY_BYTES) return json({ error: 'too-large' }, 413);

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'bad-request' }, 400);
    payload = parsed as Record<string, unknown>;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }

  const { input } = payload;
  if (typeof input !== 'string' || !input.trim()) return json({ error: 'bad-request' }, 400);
  const mode = payload.mode === 'grownup' ? 'grownup' : 'kid';
  const tier = payload.tier === 'chat' ? 'chat' : 'tile';

  const model = tier === 'chat' ? CHAT_MODEL : TILE_MODEL;
  const upstreamBody = {
    model,
    instructions: systemPrompt(mode, tier),
    input: input.slice(0, 10_000),
    text: { format: { type: 'json_schema', name: REPLY_SCHEMA_NAME, strict: true, schema: REPLY_SCHEMA } },
    reasoning: { effort: /^gpt-6(?:\.\d+)?-(?:terra|luna)\b/.test(model) ? 'none' : 'low' },
    max_output_tokens: 400,
    store: false,
  };

  let upstream: Response;
  try {
    upstream = await fetch(OPENAI_RESPONSES_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(upstreamBody),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    return json({ error: 'network' }, 502);
  }

  if (!upstream.ok) {
    return json({ error: upstream.status === 429 ? 'busy' : 'provider' }, upstream.status === 429 ? 429 : 502);
  }

  let data: Record<string, unknown>;
  try {
    data = (await upstream.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'reply' }, 502);
  }
  if (data.status !== 'completed') return json({ error: 'reply' }, 502);

  let text = '';
  const output = Array.isArray(data.output) ? data.output : [];
  for (const item of output) {
    if (!item || typeof item !== 'object' || (item as Record<string, unknown>).type !== 'message') continue;
    const content = Array.isArray((item as Record<string, unknown>).content) ? ((item as Record<string, unknown>).content as unknown[]) : [];
    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      const rec = part as Record<string, unknown>;
      if (rec.type === 'refusal') return json({ error: 'refused' }, 422);
      if (rec.type === 'output_text' && typeof rec.text === 'string') text += rec.text;
    }
  }
  if (!text) return json({ error: 'reply' }, 502);
  return json({ text }, 200);
}
