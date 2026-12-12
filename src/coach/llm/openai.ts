// OpenAI adapter (DESIGN.md 7.8). Checked on 2026-12-10 against developers.openai.com (through Context7) and
// a live CORS preflight:
// - Endpoint: POST https://api.openai.com/v1/responses, the Responses API (OpenAI's API for new work; Chat
//   Completions still exists). Key in `Authorization: Bearer`. Structured output through
//   text.format {type: 'json_schema', strict: true}. The JSON arrives in the `output_text` parts of the
//   `message` output item when status is `completed`; a refusal arrives as a `refusal` part instead.
// - Browser access: api.openai.com answers CORS preflights from any origin for authorization and
//   content-type, so the iPad calls it directly with the grown-up's key.
// - Models: GPT-6.2 Astra (flagship), GPT-6.2 Sol, GPT-6.1 Terra ("fast, efficient", OpenAI's pick for new
//   low-latency, high-volume work and the successor it names for GPT-5 mini) and GPT-6 Luna (lowest cost and
//   latency). Default: gpt-6.1-terra, which also writes "clear, natural" text.
// - reasoning.effort 'none' (no reasoning, the fastest) is accepted by Terra and Luna only; Astra and Sol start
//   at 'low'. Sampling settings are not sent.
// - store: false, so the exchange is not kept as a stored response.
import { parseReply } from './checks';
import { REPLY_SCHEMA, REPLY_SCHEMA_NAME, systemPrompt, userMessage } from './prompt';
import { LlmCallError, field, list, postJson, toAdapter } from './types';
import type { LlmAdapter, LlmCall } from './types';

export const OPENAI_URL = 'https://api.openai.com/v1/responses';
export const OPENAI_DEFAULT_MODEL = 'gpt-6.1-terra';

/** The lowest reasoning effort the model accepts. */
export function openaiEffort(model: string): 'none' | 'low' {
  return /^gpt-6(?:\.\d+)?-(?:terra|luna)\b/.test(model) ? 'none' : 'low';
}

export const callOpenAI: LlmCall = async (request, settings, signal) => {
  const key = settings.key?.trim();
  if (!key) throw new LlmCallError('not-set-up');
  const model = settings.model?.trim() || OPENAI_DEFAULT_MODEL;
  const body = {
    model,
    instructions: systemPrompt(request.mode),
    input: userMessage(request),
    text: { format: { type: 'json_schema', name: REPLY_SCHEMA_NAME, strict: true, schema: REPLY_SCHEMA } },
    reasoning: { effort: openaiEffort(model) },
    max_output_tokens: 2000,
    store: false,
  };
  const response = await postJson(OPENAI_URL, { authorization: `Bearer ${key}` }, body, signal);
  if (field(response, 'status') !== 'completed') throw new LlmCallError('reply');

  let text = '';
  for (const item of list(response, 'output')) {
    if (field(item, 'type') !== 'message') continue;
    for (const part of list(item, 'content')) {
      const type = field(part, 'type');
      if (type === 'refusal') throw new LlmCallError('refused');
      const value = field(part, 'text');
      if (type === 'output_text' && typeof value === 'string') text += value;
    }
  }
  const reply = parseReply(text);
  if (!reply) throw new LlmCallError('reply');
  return reply;
};

export const askOpenAI: LlmAdapter = toAdapter(callOpenAI);
