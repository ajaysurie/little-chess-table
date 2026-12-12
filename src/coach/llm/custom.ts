// Custom address (DESIGN.md 7.8): any OpenAI-compatible server, such as a local model, a model router, or a
// family proxy that keeps the real key off the iPad. It uses the Chat Completions shape, the one nearly every
// compatible server speaks: POST <base>/chat/completions with
// response_format {type: 'json_schema', json_schema: {name, strict, schema}}.
// - The URL may be a base ("https://proxy.example/v1") or the full ".../chat/completions" address.
// - The key is optional (a proxy may hold it) and is sent as a Bearer token only when set.
// - The model is sent only when set, because a proxy may choose it.
// - No token cap or sampling settings: compatible servers disagree on their names.
// - The server must allow cross-origin requests from the app's address, and an https page cannot call a plain
//   http address other than localhost. Either failure reads as 'network' on the Test button.
import { parseReply } from './checks';
import { REPLY_SCHEMA, REPLY_SCHEMA_NAME, systemPrompt, userMessage } from './prompt';
import { LlmCallError, field, list, postJson, toAdapter } from './types';
import type { LlmAdapter, LlmCall } from './types';

/** The chat-completions address for what the grown-up typed, or null when it is not an http(s) URL. */
export function chatCompletionsUrl(typed: string | undefined): string | null {
  const text = typed?.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const path = url.pathname.replace(/\/+$/, '');
  if (!path.endsWith('/chat/completions')) url.pathname = `${path}/chat/completions`;
  return url.toString();
}

export const callCustom: LlmCall = async (request, settings, signal) => {
  const url = chatCompletionsUrl(settings.url);
  if (!url) throw new LlmCallError('not-set-up');
  const key = settings.key?.trim();
  const model = settings.model?.trim();
  const body = {
    ...(model ? { model } : {}),
    messages: [
      { role: 'system', content: systemPrompt(request.mode) },
      { role: 'user', content: userMessage(request) },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: REPLY_SCHEMA_NAME, strict: true, schema: REPLY_SCHEMA },
    },
  };
  const response = await postJson(url, key ? { authorization: `Bearer ${key}` } : {}, body, signal);

  const choice = list(response, 'choices')[0];
  const message = field(choice, 'message');
  const refusal = field(message, 'refusal');
  if (typeof refusal === 'string' && refusal.trim()) throw new LlmCallError('refused');
  const finish = field(choice, 'finish_reason');
  if (finish === 'length' || finish === 'content_filter') throw new LlmCallError('reply');
  const reply = parseReply(field(message, 'content'));
  if (!reply) throw new LlmCallError('reply');
  return reply;
};

export const askCustom: LlmAdapter = toAdapter(callCustom);
