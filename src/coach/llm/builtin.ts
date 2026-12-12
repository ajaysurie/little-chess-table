// Built-in server proxy adapter: calls same-origin /api/coach (backed by gpt-6-luna on the server)
// so no API key is needed on the device. If the deployment has no server key (HTTP 404 or 503), the
// coach quietly falls back to offline lines for the rest of the session.
import { parseReply } from './checks';
import { REPLY_SCHEMA, REPLY_SCHEMA_NAME, systemPrompt, userMessage } from './prompt';
import { LlmCallError, failureForStatus, field, toAdapter } from './types';
import type { LlmAdapter, LlmCall } from './types';

export const BUILTIN_URL = '/api/coach';
export const BUILTIN_DEFAULT_MODEL = 'gpt-6-luna';

let serverUnavailable = false;

export function resetBuiltinAvailability(): void {
  serverUnavailable = false;
}

export const callBuiltin: LlmCall = async (request, _settings, signal) => {
  if (serverUnavailable) throw new LlmCallError('not-set-up');
  let response: Response;
  try {
    response = await fetch(BUILTIN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mode: request.mode,
        tier: request.tier ?? 'tile',
        instructions: systemPrompt(request.mode, request.tier),
        input: userMessage(request),
        schema: REPLY_SCHEMA,
        schemaName: REPLY_SCHEMA_NAME,
      }),
      signal,
    });
  } catch {
    throw new LlmCallError(signal.aborted ? 'timeout' : 'network');
  }
  if (response.status === 404 || response.status === 503) {
    serverUnavailable = true;
    throw new LlmCallError('not-set-up');
  }
  if (!response.ok) throw new LlmCallError(failureForStatus(response.status));
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new LlmCallError(signal.aborted ? 'timeout' : 'reply');
  }
  const text = field(data, 'text');
  if (typeof text !== 'string') throw new LlmCallError('reply');
  const reply = parseReply(text);
  if (!reply) throw new LlmCallError('reply');
  return reply;
};

export const askBuiltin: LlmAdapter = toAdapter(callBuiltin);
