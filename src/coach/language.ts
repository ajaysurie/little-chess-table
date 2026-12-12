// How the coach talks (DESIGN.md 7.7), as code. Every coach line and every language-model reply
// passes through checkLine before anyone hears it.
import type { Mode } from './types';

export const LIMITS = {
  kid: { sentences: 2, words: 28, wordsPerSentence: 16 },
  grownup: { sentences: 4 },
} as const;

/** Words the coach never says to the player (DESIGN.md 7.7). */
export const NEVER_WORDS = [
  'blunder',
  'mistake',
  'wrong',
  'bad',
  'lose',
  'lost',
  'losing',
  'hanging',
  'careful',
  'careless',
  'silly',
  'oops',
  'engine',
  'evaluation',
  'tempo',
  'material',
  'inaccuracy',
  'should have',
  'you forgot',
] as const;

// Each never-list word with the forms a sentence could carry it in.
const NEVER_PATTERNS: readonly [string, RegExp][] = [
  ['blunder', /\bblunder(?:s|ed|ing)?\b/],
  ['mistake', /\bmistak(?:e|es|en)\b/],
  ['wrong', /\bwrong(?:ly)?\b/],
  ['bad', /\bbad(?:ly)?\b/],
  ['lose', /\blos(?:e|es|er|ers)\b/],
  ['lost', /\blost\b/],
  ['losing', /\blosing\b/],
  ['hanging', /\b(?:hanging|hangs?|hung)\b/],
  ['careful', /\bcareful(?:ly)?\b/],
  ['careless', /\bcareless(?:ly)?\b/],
  ['silly', /\bsilly\b/],
  ['oops', /\bo+ps\b/],
  ['engine', /\bengines?\b/],
  ['evaluation', /\bevaluat(?:ion|ions|e|es|ed)\b/],
  ['tempo', /\btemp(?:o|os|i)\b/],
  ['material', /\bmaterials?\b/],
  ['inaccuracy', /\binaccura(?:cy|cies|te)\b/],
  ['should have', /\bshould(?: have|'ve|ve)\b/],
  ['you forgot', /\byou forgot\b/],
];

const SQUARE_NAME = /\b[a-h][1-8]\b/gi;
const CLOSERS = `"')\\]”’`;
const SENTENCE_BREAK = new RegExp(`(?<=[.!?][${CLOSERS}]*)\\s+`);

/**
 * Splits text into sentences. A sentence ends at `.`, `?` or `!` followed by a space or the end,
 * so decimals ("+0.4") and compact move numbers ("4.O-O", "12...Bg4") stay inside one sentence.
 */
export function splitSentences(text: string): string[] {
  return text
    .trim()
    .split(SENTENCE_BREAK)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Words in a piece of text: whitespace-separated tokens that hold a letter or a digit. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

export interface LineCheck {
  ok: boolean;
  /** one readable entry per broken rule, e.g. "sentences: 3 (at most 2)" */
  problems: string[];
}

/** Checks a line against the limits of its mode (DESIGN.md 7.7). */
export function checkLine(text: string, mode: Mode): LineCheck {
  const problems: string[] = [];
  const sentences = splitSentences(text);
  if (sentences.length === 0) return { ok: false, problems: ['empty: no words'] };

  if (mode === 'grownup') {
    if (sentences.length > LIMITS.grownup.sentences) {
      problems.push(`sentences: ${sentences.length} (at most ${LIMITS.grownup.sentences})`);
    }
    return { ok: problems.length === 0, problems };
  }

  const limit = LIMITS.kid;
  if (sentences.length > limit.sentences) {
    problems.push(`sentences: ${sentences.length} (at most ${limit.sentences})`);
  }
  const words = countWords(text);
  if (words > limit.words) problems.push(`words: ${words} (at most ${limit.words})`);
  sentences.forEach((s, i) => {
    const n = countWords(s);
    if (n > limit.wordsPerSentence) {
      problems.push(`sentence ${i + 1} words: ${n} (at most ${limit.wordsPerSentence})`);
    }
  });

  const lower = text.toLowerCase().replace(/[‘’]/g, "'");
  for (const [word, re] of NEVER_PATTERNS) {
    if (re.test(lower)) problems.push(`never-list word: ${word}`);
  }

  const squares = text.match(SQUARE_NAME);
  if (squares) problems.push(`square name: ${[...new Set(squares.map((s) => s.toLowerCase()))].join(', ')}`);

  // Scores: any number left once square names are gone, or the word centipawn.
  const withoutSquares = text.replace(SQUARE_NAME, ' ');
  const score = /[+\-−]?\d+(?:\.\d+)?/.exec(withoutSquares);
  if (score) problems.push(`score: ${score[0]}`);
  else if (/\bcentipawns?\b/i.test(text)) problems.push('score: centipawn');

  return { ok: problems.length === 0, problems };
}
