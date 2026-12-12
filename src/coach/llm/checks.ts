// Reply checks (DESIGN.md 7.8). A model reply is used only if every check passes; otherwise the offline
// line is spoken and the child never sees why. The Kid Mode language rules of 7.7 are restated here as
// code so this file stands alone.
import type { Mode } from '../types';
import type { LlmAllowed, LlmReply, LlmRequest } from './types';

/** The five checks, in the order they run. */
export type CheckName = 'schema' | 'allowed' | 'show' | 'length' | 'words';

export type CheckResult = { ok: true; reply: LlmReply } | { ok: false; check: CheckName; detail: string };

export interface LengthLimits {
  sentences: number;
  words: number;
  wordsPerSentence: number;
}

export const LENGTH_LIMITS: Readonly<Record<Mode, LengthLimits>> = {
  kid: { sentences: 2, words: 28, wordsPerSentence: 16 },
  grownup: { sentences: 4, words: Number.POSITIVE_INFINITY, wordsPerSentence: Number.POSITIVE_INFINITY },
};

/** The never-list of DESIGN.md 7.7, each with its everyday forms. */
const NEVER_SAY: ReadonlyArray<readonly [string, RegExp]> = [
  ['blunder', /\bblunder(?:s|ed|ing)?\b/i],
  ['mistake', /\bmistak(?:e|es|en)\b/i],
  ['wrong', /\bwrong(?:ly)?\b/i],
  ['bad', /\bbad(?:ly)?\b/i],
  ['lose', /\blos(?:e|es|er|ers)\b/i],
  ['lost', /\blost\b/i],
  ['losing', /\blosing\b/i],
  ['hanging', /\bhang(?:s|ing)?\b/i],
  ['careful', /\bcareful(?:ly)?\b/i],
  ['careless', /\bcareless(?:ly|ness)?\b/i],
  ['silly', /\bsilly\b/i],
  ['oops', /\boops\b/i],
  ['engine', /\bengines?\b/i],
  ['evaluation', /\bevaluations?\b/i],
  ['tempo', /\btemp(?:o|os|i)\b/i],
  ['material', /\bmaterial\b/i],
  ['inaccuracy', /\binaccura(?:cy|cies|te)\b/i],
  ['should have', /\bshould(?:\s+have|['’]ve)\b/i],
  ['you forgot', /\byou\s+forgot\b/i],
];

/** Anything that reads as an engine score: +0.3, -1, 1.5, 62%, 30 cp, #3, M3, "three points", "score". */
const SCORE: readonly RegExp[] = [
  /(?:^|[\s(])[+\-−±]\s?\d/,
  /\d[.,]\d/,
  /\d\s*%/,
  /\bcentipawns?\b|\b\d+\s*cp\b/i,
  /(?:^|\s)#-?\d/,
  /\bM-?\d+\b/,
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+points?\b/i,
  /\bscores?\b/i,
];

const SQUARE = /(?<![A-Za-z0-9])[a-h][1-8](?![A-Za-z0-9])/gi;

/** SAN (castling, piece moves, pawn captures, promotions) and UCI. A bare pawn push looks like a square. */
const MOVE =
  /(?<![A-Za-z0-9])(?:O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?|[a-h]x[a-h][1-8](?:=?[QRBN])?|[a-h][1-8][a-h][1-8][qrbn]?|[a-h][1-8]=?[QRBN])[+#]?(?![A-Za-z0-9])/g;

const PIECE_WORD = /\b(pawn|knight|bishop|rook|queen|king)(?:s|['’]s)?\b/gi;

const PIECE_BY_SYMBOL: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** Words that make a run of capitalised words an opening's name, such as "Queen's Gambit" or "Four Knights Game". */
const OPENING_WORD = /\b(?:Gambit|Countergambit|Game|Defen[cs]e|Opening|Attack|Indian|Variation|System)\b/;

const NAME_SLOT = /\{name\}/i;

/** Check 1: the reply parses (from JSON text or an object) and is exactly {say: string, show: string[]}. */
export function parseReply(raw: unknown): LlmReply | null {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 2 || !keys.includes('say') || !keys.includes('show')) return null;
  const { say, show } = record;
  if (typeof say !== 'string' || !Array.isArray(show)) return null;
  if (!show.every((id): id is string => typeof id === 'string')) return null;
  const text = say.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return { say: text, show: [...new Set(show)] };
}

/** Runs the checks in order and reports the first that fails. */
export function checkReply(
  raw: unknown,
  request: Pick<LlmRequest, 'mode' | 'allowed' | 'factIds' | 'draft' | 'conceptTerm' | 'tier'>,
): CheckResult {
  const reply = parseReply(raw);
  if (!reply) return { ok: false, check: 'schema', detail: 'not {"say": string, "show": string[]}' };

  const unlisted = firstUnlisted(reply.say, request);
  if (unlisted) return { ok: false, check: 'allowed', detail: unlisted };

  const ids = new Set(request.factIds ?? []);
  const unknownId = reply.show.find((id) => !ids.has(id));
  if (unknownId !== undefined) return { ok: false, check: 'show', detail: `unknown fact id "${unknownId}"` };

  const tooLong = lengthProblem(reply.say, request.mode);
  if (tooLong) return { ok: false, check: 'length', detail: tooLong };

  if (request.mode === 'kid') {
    const word = kidWordProblem(reply.say);
    if (word) return { ok: false, check: 'words', detail: word };
  }

  // Never let the model hallucinate a specific tactic name (fork, pin, skewer, discovered, stalemate)
  // that was not in the verified draft or concept term (unless answering an open-ended chat question).
  if (request.tier !== 'chat') {
    const phantom = phantomTactic(reply.say, request.draft, request.conceptTerm);
    if (phantom) return { ok: false, check: 'words', detail: `unverified tactic "${phantom}"` };
  }
  return { ok: true, reply };
}

const TACTIC_WORDS: ReadonlyArray<readonly [string, RegExp]> = [
  ['fork', /\bfork(?:s|ed|ing)?\b/i],
  ['pin', /\bpin(?:s|ned|ning)?\b/i],
  ['skewer', /\bskewer(?:s|ed|ing)?\b/i],
  ['discovered', /\bdiscovered\b/i],
  ['en passant', /\ben passant\b/i],
];

function phantomTactic(say: string, draft: string | undefined, conceptTerm: string | undefined): string | undefined {
  const allowedSource = `${draft ?? ''} ${conceptTerm ?? ''}`;
  for (const [label, re] of TACTIC_WORDS) {
    if (re.test(say) && !re.test(allowedSource)) return label;
  }
  return undefined;
}

/** The reply when every check passes, else null. */
export function acceptReply(
  raw: unknown,
  request: Pick<LlmRequest, 'mode' | 'allowed' | 'factIds' | 'draft' | 'conceptTerm' | 'tier'>,
): LlmReply | null {
  const result = checkReply(raw, request);
  return result.ok ? result.reply : null;
}

/**
 * Sentences as the coach says them: one utterance each. A move number ("12." or "12...") and the
 * abbreviations e.g., i.e. and vs. do not end a sentence.
 */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (const end of text.matchAll(/[.!?…]+["'”’)\]]*(?=\s|$)/g)) {
    const before = text.slice(start, end.index);
    if (end[0].startsWith('.') && (/(?:^|\s)\d+$/.test(before) || /\b(?:e\.g|i\.e|vs)$/i.test(before))) continue;
    const stop = end.index + end[0].length;
    const sentence = text.slice(start, stop).trim();
    if (sentence) sentences.push(sentence);
    start = stop;
  }
  const rest = text.slice(start).trim();
  if (rest) sentences.push(rest);
  return sentences;
}

/** Words as a reader counts them: whitespace-separated tokens with a letter or digit ({name} is one word). */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

/** The squares, piece names and moves a text names. A bare square may also be a pawn move. */
export function namesIn(text: string): LlmAllowed {
  const moves = [...text.matchAll(MOVE)].map((m) => m[0]);
  const squares = [...text.matchAll(SQUARE)].map((m) => m[0].toLowerCase());
  const pieces = [...withoutOpeningNames(text).matchAll(PIECE_WORD)].map((m) => m[1].toLowerCase());
  return { squares, pieces, moves };
}

/** Check 2: every square, piece name and move in `say` is allowed. Names the app's own DRAFT uses are allowed too. */
function firstUnlisted(say: string, request: Pick<LlmRequest, 'allowed' | 'draft'>): string | undefined {
  const fromDraft = namesIn(request.draft ?? '');
  const allowed: Partial<LlmAllowed> = request.allowed ?? {};
  const squares = new Set([...(allowed.squares ?? []), ...fromDraft.squares].map((s) => s.trim().toLowerCase()));
  const moves = new Set([...(allowed.moves ?? []), ...fromDraft.moves].map(moveKey));
  const pieces = new Set(
    [...(allowed.pieces ?? []), ...fromDraft.pieces].map(pieceKey).filter((p): p is string => p !== undefined),
  );
  const named = namesIn(say);
  const move = named.moves.find((m) => !moves.has(moveKey(m)));
  if (move) return `move ${move} is not in the facts`;
  // A bare square can be a pawn move in notation ("1.e4"), so either list allows it.
  const square = named.squares.find((s) => !squares.has(s) && !moves.has(s));
  if (square) return `square ${square} is not in the facts`;
  const piece = named.pieces.find((p) => !pieces.has(p));
  if (piece) return `piece ${piece} is not in the facts`;
  return undefined;
}

/** Check 4: the mode's sentence and word limits. */
function lengthProblem(say: string, mode: Mode): string | undefined {
  const limits = LENGTH_LIMITS[mode];
  const sentences = splitSentences(say);
  if (sentences.length > limits.sentences) return `${sentences.length} sentences, limit ${limits.sentences}`;
  const words = countWords(say);
  if (words > limits.words) return `${words} words, limit ${limits.words}`;
  const longest = Math.max(...sentences.map(countWords));
  if (longest > limits.wordsPerSentence) return `${longest} words in a sentence, limit ${limits.wordsPerSentence}`;
  return undefined;
}

/**
 * Check 5, Kid Mode: no never-list word and no score. With them the other 7.7 rules a model could
 * break: no square names (or notation, which names squares), and no player name outside the greeting
 * and the end of a game, neither of which ever goes to a model.
 */
function kidWordProblem(say: string): string | undefined {
  const never = NEVER_SAY.find(([, pattern]) => pattern.test(say));
  if (never) return `says "${never[0]}"`;
  if (SCORE.some((pattern) => pattern.test(say))) return 'gives a score';
  const named = namesIn(say);
  if (named.moves.length > 0) return `uses notation (${named.moves[0]})`;
  if (named.squares.length > 0) return `names a square (${named.squares[0]})`;
  if (NAME_SLOT.test(say)) return 'uses the player name';
  return undefined;
}

function withoutOpeningNames(text: string): string {
  return text.replace(/[A-Z][\w'’-]*(?:\s+[A-Z][\w'’-]*)+/g, (run) => (OPENING_WORD.test(run) ? ' ' : run));
}

function moveKey(move: string): string {
  const plain = move.trim().replace(/^\d+\.+\s*/, '').replace(/[+#!?]+$/, '').replace('=', '');
  return /^0-0(?:-0)?$/.test(plain) ? plain.replace(/0/g, 'O') : plain;
}

function pieceKey(piece: string): string | undefined {
  const text = piece.trim().toLowerCase();
  const symbol = /^[wb]?([pnbrqk])$/.exec(text)?.[1];
  if (symbol) return PIECE_BY_SYMBOL[symbol];
  const name = text.replace(/(?:['’]s|s)$/, '');
  return Object.values(PIECE_BY_SYMBOL).includes(name) ? name : undefined;
}
