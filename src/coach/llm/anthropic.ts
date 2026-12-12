// Anthropic adapter (DESIGN.md 7.8). Written after loading the claude-api skill on 2026-12-10, following its
// current defaults for claude-opus-5-5:
// - The official SDK, imported on demand so it never weighs on the first paint, created with the grown-up's
//   key and dangerouslyAllowBrowser (the key lives on this iPad by design, and the corner says so).
// - messages.parse with output_config.format for the reply schema; content read by block type.
// - effort "low" and max_tokens 2000: the model always thinks and thinking counts toward max_tokens.
// - No temperature, top_p, thinking setting or assistant prefill: each returns a 400 on this model.
// - Server-side refusal fallback is on (fallbacks "default", beta header server-side-fallback-2026-07-01),
//   the skill's default for this model. That needs the beta namespace. A model without fallbacks simply
//   runs alone. A final stop_reason "refusal", and every error, still means no reply.
// - maxRetries 0: one call per coach answer, and the 2 s limit leaves no room for a retry.
// Browser access checked 2026-12-10: SDK 1.20 sends the key as `Authorization: Bearer`, and api.anthropic.com
// answers a CORS preflight from any origin for every header the SDK sends (authorization, anthropic-version,
// anthropic-beta, anthropic-dangerous-direct-browser-access, content-type and the x-stainless-* set).
import { parseReply } from './checks';
import { REPLY_SCHEMA, systemPrompt, userMessage } from './prompt';
import { LlmCallError, failureForStatus, toAdapter } from './types';
import type { LlmAdapter, LlmCall, LlmFailure } from './types';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';
/** Pinned, with no auth token, so the grown-up's key goes only to Anthropic whatever the environment holds. */
export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

export const callAnthropic: LlmCall = async (request, settings, signal) => {
  const apiKey = settings.key?.trim();
  if (!apiKey) throw new LlmCallError('not-set-up');
  const [{ default: Anthropic }, { betaJSONSchemaOutputFormat }] = await Promise.all([
    import('@anthropic-ai/sdk'),
    import('@anthropic-ai/sdk/helpers/beta/json-schema'),
  ]);
  const client = new Anthropic({
    apiKey,
    authToken: null,
    baseURL: ANTHROPIC_BASE_URL,
    dangerouslyAllowBrowser: true,
    maxRetries: 0,
  });

  let message;
  try {
    message = await client.beta.messages.parse(
      {
        model: settings.model?.trim() || ANTHROPIC_DEFAULT_MODEL,
        max_tokens: 2000,
        system: systemPrompt(request.mode),
        messages: [{ role: 'user', content: userMessage(request) }],
        output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(REPLY_SCHEMA) },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { signal },
    );
  } catch (error) {
    let reason: LlmFailure = 'reply';
    if (signal.aborted || error instanceof Anthropic.APIUserAbortError) reason = 'timeout';
    else if (error instanceof Anthropic.APIConnectionTimeoutError) reason = 'timeout';
    else if (error instanceof Anthropic.APIConnectionError) reason = 'network';
    else if (error instanceof Anthropic.APIError && typeof error.status === 'number') reason = failureForStatus(error.status);
    throw new LlmCallError(reason);
  }

  if (message.stop_reason === 'refusal') throw new LlmCallError('refused');
  for (const block of message.content) {
    if (block.type !== 'text') continue;
    const reply = parseReply(block.parsed_output);
    if (reply) return reply;
  }
  throw new LlmCallError('reply');
};

export const askAnthropic: LlmAdapter = toAdapter(callAnthropic);
