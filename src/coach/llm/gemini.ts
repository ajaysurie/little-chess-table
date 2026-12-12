// Google Gemini adapter (DESIGN.md 7.8). Checked on 2026-12-10 against ai.google.dev (through Context7) and a
// live CORS preflight:
// - Endpoint: POST https://generativelanguage.googleapis.com/v1beta/interactions, the Interactions API, which
//   Google has recommended for all new projects since it became generally available in June 2026
//   (generateContent is now called legacy). Key in the x-goog-api-key header. Structured output through
//   response_format {type: 'text', mime_type: 'application/json', schema}. With status `completed`, the JSON
//   is the text content of the `model_output` steps. A blocked request comes back as an HTTP 400.
// - store: false. Otherwise the API keeps every interaction (55 days on the paid tier, 1 day on the free one).
// - Browser access: the endpoint answers CORS preflights for x-goog-api-key and content-type.
// - Models: Google tells new projects to start on Gemini 3.5 Flash-Lite or Gemini 3.8 Flash. Default:
//   gemini-3.5-flash-lite, "the fastest, lowest-cost" current model, which already thinks at its lowest level
//   ('minimal') by default. No thinking level is sent, because 3.8 Flash rejects 'minimal' and a grown-up may
//   pick it. Sampling settings are not sent (Gemini 3.6 and later ignore them anyway).
import { parseReply } from './checks';
import { REPLY_SCHEMA, systemPrompt, userMessage } from './prompt';
import { LlmCallError, field, list, postJson, toAdapter } from './types';
import type { LlmAdapter, LlmCall } from './types';

export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export const callGemini: LlmCall = async (request, settings, signal) => {
  const key = settings.key?.trim();
  if (!key) throw new LlmCallError('not-set-up');
  const body = {
    model: settings.model?.trim() || GEMINI_DEFAULT_MODEL,
    system_instruction: systemPrompt(request.mode),
    input: userMessage(request),
    response_format: { type: 'text', mime_type: 'application/json', schema: REPLY_SCHEMA },
    generation_config: { max_output_tokens: 2000 },
    store: false,
  };
  const response = await postJson(GEMINI_URL, { 'x-goog-api-key': key }, body, signal);
  // Some documented examples leave `status` out of a finished interaction; any other status means no answer.
  const status = field(response, 'status');
  if (status !== undefined && status !== 'completed') throw new LlmCallError('reply');

  let text = '';
  for (const step of list(response, 'steps')) {
    if (field(step, 'type') !== 'model_output') continue;
    for (const part of list(step, 'content')) {
      const value = field(part, 'text');
      if (field(part, 'type') === 'text' && typeof value === 'string') text += value;
    }
  }
  const reply = parseReply(text);
  if (!reply) throw new LlmCallError('reply');
  return reply;
};

export const askGemini: LlmAdapter = toAdapter(callGemini);
