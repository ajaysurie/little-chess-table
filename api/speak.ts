// Built-in natural TTS proxy for Ollie using OpenAI gpt-4o-mini-tts.
// Returns audio/mpeg with long cache headers so recurring coach lines are cached
// by the browser and CDN. Returns 503 when OPENAI_API_KEY is unset so self-hosted
// static deployments fall back cleanly to browser speechSynthesis.

const OPENAI_SPEECH_URL = 'https://api.openai.com/v1/audio/speech';
const DEFAULT_TTS_MODEL = process.env.OPENAI_TTS_MODEL?.trim() || 'gpt-4o-mini-tts';
const DEFAULT_TTS_VOICE = process.env.OPENAI_TTS_VOICE?.trim() || 'sage';
const MAX_TEXT_CHARS = 320;
const WINDOW_MS = 10 * 60_000;
const PER_IP_LIMIT = 80;
const ipHits = new Map<string, number[]>();

const INSTRUCTIONS = {
  kid: 'Speak as a warm, calm, gentle wooden owl chess coach talking to a 6-year-old. Natural, unhurried, reassuring, clear pronunciation, never loud or cartoonish.',
  grownup: 'Speak calmly, clearly, and naturally as a friendly chess coach. Unhurried and concise.',
} as const;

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

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return new Response(JSON.stringify({ error: 'not-configured' }), { status: 503, headers: { 'content-type': 'application/json' } });

  if (!allowIp(clientIp(request))) {
    return new Response(JSON.stringify({ error: 'busy' }), {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '600' },
    });
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return new Response(JSON.stringify({ error: 'bad-request' }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: 'bad-request' }), { status: 400, headers: { 'content-type': 'application/json' } });
  }

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const mode = body.mode === 'grownup' ? 'grownup' : 'kid';
  if (!text || text.length > MAX_TEXT_CHARS) {
    return new Response(JSON.stringify({ error: 'invalid-text' }), { status: 400, headers: { 'content-type': 'application/json' } });
  }

  let upstream: Response;
  try {
    upstream = await fetch(OPENAI_SPEECH_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: DEFAULT_TTS_MODEL,
        voice: DEFAULT_TTS_VOICE,
        input: text,
        instructions: INSTRUCTIONS[mode],
        response_format: 'mp3',
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return new Response(JSON.stringify({ error: 'network' }), { status: 502, headers: { 'content-type': 'application/json' } });
  }

  if (!upstream.ok) {
    return new Response(JSON.stringify({ error: upstream.status === 429 ? 'busy' : 'provider' }), {
      status: upstream.status === 429 ? 429 : 502,
      headers: { 'content-type': 'application/json' },
    });
  }

  const audio = await upstream.arrayBuffer();
  return new Response(audio, {
    status: 200,
    headers: {
      'content-type': 'audio/mpeg',
      'cache-control': 'public, max-age=604800, immutable',
    },
  });
}
