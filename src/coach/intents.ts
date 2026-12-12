// The intent parser (DESIGN.md 7.3). No model involved: lowercase, strip punctuation, apply the
// word fixes, then test the patterns in order. Tiles and voice both end up as a ParsedIntent.
import type { PieceSymbol, Square } from '../chess/types';
import { PIECE_NAME } from '../chess/types';
import type { ExplainTopic, Intent, Mode, ParsedIntent } from './types';

/** The question tiles: Kid Mode shows safe, hint, why, take; Grown-Up Mode best, threat, why, position. */
export type Tile = 'safe' | 'hint' | 'why' | 'take' | 'best' | 'threat' | 'position';

const NUMBER_WORDS: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
};

const PIECE_WORDS: Record<string, PieceSymbol> = {
  pawn: 'p',
  knight: 'n',
  bishop: 'b',
  rook: 'r',
  queen: 'q',
  king: 'k',
};

/** Lowercase, spell out contractions, and turn every other punctuation mark into a space. */
function clean(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/\b(what|that|it|who|where|how|there|here)'s\b/g, '$1 is')
    .replace(/\bwhats\b/g, 'what is')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/\bcan't\b/g, 'can not')
    .replace(/\b(\w+)n't\b/g, '$1 not')
    .replace(/\bdont\b/g, 'do not')
    .replace(/\bi'm\b/g, 'i am')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The word fixes of DESIGN.md 7.3, exactly. */
function fixWords(text: string): string {
  return text
    .replace(/\b(?:on passant|in passing|on pass on)\b/g, 'en passant')
    .replace(/\bcheck mate\b/g, 'checkmate')
    .replace(/\b(?:night|nite|horse|horsey|pony)\b/g, 'knight')
    .replace(/\b(?:tower|rock|brook|rookie)\b/g, 'rook')
    .replace(/\b(my|the|your|a|his|her|their|that|this) castle\b/g, '$1 rook')
    .replace(/\b(?:pond|pon|paw|porn)\b/g, 'pawn')
    .replace(/\bkween\b/g, 'queen');
}

/** Normalises raw speech or typed text the way the parser sees it. */
export function normalizeQuestion(text: string): string {
  return fixWords(clean(text));
}

const TOPIC_PATTERNS: readonly [ExplainTopic, RegExp][] = [
  ['checkmate', /\bcheckmates?\b/],
  ['stalemate', /\bstalemates?\b/],
  ['check', /\bchecks?\b/],
  ['enPassant', /\ben passant\b/],
  ['castling', /\b(?:castling|castles?|castled)\b/],
  ['promotion', /\b(?:promotions?|promot(?:e|es|ed|ing))\b/],
  ['fork', /\b(?:forks?|forking|forked)\b/],
  ['skewer', /\b(?:skewers?|skewering|skewered)\b/],
  ['discoveredAttack', /\bdiscovered (?:attack|check)\b/],
  ['pin', /\b(?:pins?|pinned|pinning)\b/],
  ['develop', /\b(?:develop(?:ing|ment|ed)?)\b/],
  ['center', /\b(?:cent(?:er|re))\b/],
  ['trade', /\b(?:trades?|trading)\b/],
  ['p', /\bpawns?\b/],
  ['n', /\bknights?\b/],
  ['b', /\bbishops?\b/],
  ['r', /\brooks?\b/],
  ['q', /\bqueens?\b/],
  ['k', /\bkings?\b/],
];

function readTopic(text: string): ExplainTopic | undefined {
  for (const [topic, re] of TOPIC_PATTERNS) if (re.test(text)) return topic;
  return undefined;
}

const TOPIC_WORDS =
  'checkmates?|stalemates?|checks?|en passant|castling|castles?|castled|promotions?|promot(?:e|es|ed|ing)|' +
  'forks?|forking|forked|skewers?|skewering|skewered|discovered (?:attack|check)|pins?|pinned|pinning|' +
  'develop(?:ing|ment|ed)?|cent(?:er|re)|trades?|trading|pawns?|knights?|bishops?|rooks?|queens?|kings?';

// The topic ends the question ("what is a fork", "what is the queen"), allowing one describing word
// before it ("what is a discovered check"). So "what is the best move for my knight" is not EXPLAIN,
// and "what is the knight doing" stays a WHY question.
const EXPLAIN_FORMS: readonly RegExp[] = [
  new RegExp(`\\bwhat (?:is|are) (?:a |an |the )?(?:\\w+ )?(${TOPIC_WORDS})(?: in chess)?(?: please)?$`),
  new RegExp(`\\bwhat (?:does|do) (?:a |an |the )?(?:\\w+ )?(${TOPIC_WORDS}) mean\\b`),
  new RegExp(`\\bhow (?:does|do|can) (?:the |a |an )?(?:\\w+ )?(${TOPIC_WORDS}) move\\b`),
];

/** EXPLAIN: "what is ...", "what does ... mean", "how does the ... move", with a topic. */
function readExplain(text: string): ExplainTopic | undefined {
  for (const form of EXPLAIN_FORMS) {
    const m = form.exec(text);
    if (m) return readTopic(m[1]);
  }
  return undefined;
}

/** SAFE reads a piece name (the one after "my" first) and a square. */
function readPiece(text: string): PieceSymbol | undefined {
  const mine = /\bmy (pawn|knight|bishop|rook|queen|king)s?\b/.exec(text);
  if (mine) return PIECE_WORDS[mine[1]];
  const any = /\b(pawn|knight|bishop|rook|queen|king)s?\b/.exec(text);
  return any ? PIECE_WORDS[any[1]] : undefined;
}

function readSquare(text: string): Square | undefined {
  const m = /\b([a-h]) ?([1-8]|one|two|three|four|five|six|seven|eight)\b/.exec(text);
  if (!m) return undefined;
  return `${m[1]}${NUMBER_WORDS[m[2]] ?? m[2]}` as Square;
}

interface Rule {
  intent: Intent;
  patterns: readonly RegExp[];
  grownupOnly?: boolean;
}

// In the order of DESIGN.md 7.3. EXPLAIN sits between REPEAT and SAFE and is handled in place.
const BEFORE_EXPLAIN: readonly Rule[] = [
  { intent: 'STOP', patterns: [/\bstop\b/, /\bquiet\b/, /\bsh+\b/] },
  { intent: 'UNDO', patterns: [/\btake back\b/, /\bundo\b/, /\bgo back\b/, /\btake it back\b/] },
  { intent: 'NEW_GAME', patterns: [/\bnew game\b/, /\bstart over\b/, /\bplay again\b/] },
  { intent: 'REPEAT', patterns: [/\bagain\b/, /\brepeat\b/, /\bsay that again\b/] },
];

const AFTER_EXPLAIN: readonly Rule[] = [
  {
    intent: 'SAFE',
    patterns: [/\b(?:un)?safe\b/, /\bdanger/, /\bprotect/, /\battack/, /\bcan\b.*\btake my\b/, /\btake my\b/],
  },
  { intent: 'TAKE', patterns: [/\bwhat can i take\b/, /\bcan i take\b/, /\bcaptur/, /\bfree\b/] },
  { intent: 'WHY', patterns: [/\bwhy\b/, /\bwhat (?:is|are)\b.*\bdoing\b/] },
  {
    intent: 'HINT',
    patterns: [
      /\bhints?\b/,
      /\bhelp/,
      /\bstuck\b/,
      /\bideas?\b/,
      /\bwhat (?:should|do) i\b/,
      /\bwhat now\b/,
      /\bdo not know\b/,
      /\banother idea\b/,
    ],
  },
  { intent: 'WINNING', patterns: [/\bwinning\b/, /\bahead\b/, /\bwho is better\b/] },
  { intent: 'BEST', patterns: [/\bbest\b/, /\btop move\b/], grownupOnly: true },
  { intent: 'THREAT', patterns: [/\bthreat/], grownupOnly: true },
  // The "Explain the position" tile has a typed twin in Grown-Up Mode.
  { intent: 'POSITION', patterns: [/\bposition\b/], grownupOnly: true },
];

function matches(rule: Rule, text: string, mode: Mode): boolean {
  if (rule.grownupOnly && mode !== 'grownup') return false;
  return rule.patterns.some((re) => re.test(text));
}

/** Turns one spoken or typed question into an intent (DESIGN.md 7.3). */
export function parseIntent(raw: string, mode: Mode): ParsedIntent {
  const text = normalizeQuestion(raw);
  for (const rule of BEFORE_EXPLAIN) if (matches(rule, text, mode)) return { intent: rule.intent, text };
  const topic = readExplain(text);
  if (topic) return { intent: 'EXPLAIN', topic, text };
  for (const rule of AFTER_EXPLAIN) {
    if (!matches(rule, text, mode)) continue;
    if (rule.intent !== 'SAFE') return { intent: rule.intent, text };
    const out: ParsedIntent = { intent: 'SAFE', text };
    const piece = readPiece(text);
    const square = readSquare(text);
    if (piece) out.piece = piece;
    if (square) out.square = square;
    return out;
  }
  return { intent: 'OTHER', text };
}

/** Speech gives up to three guesses: take the first that matches an intent other than OTHER. */
export function parseAlternatives(alternatives: readonly string[], mode: Mode): ParsedIntent {
  for (const alt of alternatives) {
    const parsed = parseIntent(alt, mode);
    if (parsed.intent !== 'OTHER') return parsed;
  }
  return parseIntent(alternatives[0] ?? '', mode);
}

const TILE_INTENT: Record<Tile, Intent> = {
  safe: 'SAFE',
  hint: 'HINT',
  why: 'WHY',
  take: 'TAKE',
  best: 'BEST',
  threat: 'THREAT',
  position: 'POSITION',
};

// A Grown-Up tile asked in Kid Mode gets the nearest Kid answer.
const KID_FALLBACK: Partial<Record<Intent, Intent>> = { BEST: 'HINT', THREAT: 'SAFE', POSITION: 'WINNING' };

/** The intent a question tile asks. */
export function intentForTile(tile: Tile, mode: Mode): ParsedIntent {
  const intent = TILE_INTENT[tile];
  return { intent: mode === 'kid' ? (KID_FALLBACK[intent] ?? intent) : intent, text: tile };
}

export interface QuestionContext {
  /** the piece the SAFE question is about when the player did not name one (selected or just moved) */
  piece?: PieceSymbol;
  /** the opponent's name, for "Why did Sleepy Cub go there?" */
  oppName?: string;
  /** at level 5 the opponent is Ollie, so the player asks "you" */
  level?: number;
}

const TOPIC_QUESTION: Record<Exclude<ExplainTopic, PieceSymbol>, string> = {
  castling: 'What is castling?',
  enPassant: 'What is en passant?',
  promotion: 'What is promotion?',
  fork: 'What is a fork?',
  pin: 'What is a pin?',
  skewer: 'What is a skewer?',
  discoveredAttack: 'What is a discovered attack?',
  develop: 'What does develop mean?',
  center: 'Why control the center?',
  trade: 'What is a trade?',
  check: 'What is check?',
  checkmate: 'What is checkmate?',
  stalemate: 'What is stalemate?',
};

function isPieceTopic(topic: ExplainTopic): topic is PieceSymbol {
  return topic.length === 1;
}

/**
 * The question in the coach's own words, shown on the card while the answer is prepared.
 * Also the label of each tile. Null when there is nothing to show (STOP, OTHER).
 */
export function questionFor(parsed: ParsedIntent, mode: Mode, ctx: QuestionContext = {}): string | null {
  switch (parsed.intent) {
    case 'SAFE': {
      const piece = parsed.piece ?? ctx.piece;
      return piece ? `Is my ${PIECE_NAME[piece]} safe?` : 'Is my piece safe?';
    }
    case 'HINT':
      return 'What do I do now?';
    case 'WHY':
      if (mode === 'grownup') return 'Why that move?';
      return ctx.oppName ? `Why did ${ctx.oppName} go there?` : 'Why did they go there?';
    case 'TAKE':
      return 'What can I take?';
    case 'WINNING':
      return 'Am I winning?';
    case 'EXPLAIN': {
      const topic = parsed.topic;
      if (!topic) return null;
      return isPieceTopic(topic) ? `How does the ${PIECE_NAME[topic]} move?` : TOPIC_QUESTION[topic];
    }
    case 'BEST':
      return 'Best move?';
    case 'THREAT':
      return 'What is the threat?';
    case 'POSITION':
      return 'Explain the position';
    case 'UNDO':
      return 'Take it back';
    case 'NEW_GAME':
      return 'New game';
    case 'REPEAT':
      return 'Say that again';
    case 'STOP':
    case 'OTHER':
      return null;
  }
}

/** The label of a question tile, e.g. "Is my knight safe?" with a knight selected. */
export function tileLabel(tile: Tile, mode: Mode, ctx: QuestionContext = {}): string {
  return questionFor(intentForTile(tile, mode), mode, ctx) ?? '';
}
