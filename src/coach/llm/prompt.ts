// The language model's instructions (DESIGN.md 7.8). The system prompt is the spec's text word for word,
// except that the first line names the coach: Ollie, the little wooden owl.
import type { Mode } from '../types';
import type { LlmRequest } from './types';

const AUDIENCE: Record<Mode, string> = {
  kid: 'a 6-year-old who knows how the pieces move',
  grownup: 'an adult beginner',
};

const HOW_TO_TALK: Record<Mode, string> = {
  kid:
    'At most 2 sentences and 28 words. At most 16 words in a sentence. Warm, clear, real chess words (develop, center, castle, defend, fork, pin, diagonal, trade) explained simply. ' +
    'Never say: blunder, mistake, wrong, bad, lose, lost, hanging, careful, silly, oops. Do not name squares like e4.',
  grownup: 'At most 4 sentences. Use notation and the proper chess term, with a short gloss the first time.',
};

export function systemPrompt(mode: Mode, tier: 'tile' | 'chat' = 'tile'): string {
  const draftRule =
    tier === 'chat'
      ? '6. Answer the player\'s question directly using FACTS (and DRAFT if helpful). Use real chess terms, never invent moves not in FACTS.'
      : '6. DRAFT is a verified answer written by the app. You may make it sound warmer and more natural, keeping the real chess term in FACTS.concept (if present). Do not invent moves or tactics not in FACTS.';
  return [
    `You are Ollie, a warm, encouraging chess teacher (a little wooden owl). You are talking to ${AUDIENCE[mode]}.`,
    '',
    'FACTS is JSON from a chess engine. It is always right.',
    '1. Say only what FACTS supports. Never calculate moves yourself. If FACTS does not answer the question, ' +
      'say so in one short sentence and offer something FACTS can show.',
    '2. Name only pieces, squares and moves listed in FACTS.allowed.',
    `3. ${HOW_TO_TALK[mode]}`,
    '4. If FACTS.plan.ask is true, ask a question instead of giving the answer.',
    '5. If the question is not about chess, answer in one kind sentence and return to the game.',
    draftRule,
    "7. Use {name} where you would say the player's name.",
    'Reply with JSON only: {"say": "...", "show": ["fact ids"]}',
  ].join('\n');
}

/** Only the last 3 question and answer pairs are ever sent. */
export const HISTORY_TURNS = 3;

/**
 * The one user message: the question, FACTS (the request's facts plus `allowed` and `factIds`),
 * the offline line as DRAFT, and the recent history. No audio and no player name ever go in here.
 */
export function userMessage(request: LlmRequest): string {
  const facts = { ...request.facts, allowed: request.allowed, factIds: request.factIds };
  const parts = [
    `QUESTION: ${oneLine(request.question)}`,
    `FACTS: ${JSON.stringify(facts)}`,
    `DRAFT: ${oneLine(request.draft)}`,
  ];
  const history = request.history.slice(-HISTORY_TURNS);
  if (history.length > 0) {
    const lines = history.flatMap((turn) => [`Q: ${oneLine(turn.q)}`, `A: ${oneLine(turn.a)}`]);
    parts.push(['HISTORY (oldest first):', ...lines].join('\n'));
  }
  return parts.join('\n\n');
}

/**
 * The reply every provider is held to through its structured output feature. The schema stays the
 * same for every request: the providers compile a schema once and reuse it, and a changing schema
 * would add that delay to every call. Check 3 tests the ids instead.
 */
export const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    say: { type: 'string', description: 'What Ollie says, following the rules.' },
    show: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ids from FACTS.factIds whose marks the app should draw. Can be empty.',
    },
  },
  required: ['say', 'show'],
  additionalProperties: false,
} as const;

export const REPLY_SCHEMA_NAME = 'coach_reply';

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
