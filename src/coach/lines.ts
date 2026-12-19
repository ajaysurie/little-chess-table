// Every coach line (DESIGN.md Appendix B, the demo lines of 8.3 and the endgame lines of 8.6),
// the variant picker, and the small wording helpers the plans share.
import type { MotifKind, SecretKind } from '../chess/types';
import type { LineId, Mode } from './types';

/** One wording, or two that alternate so the same sentence is not heard twice running. */
type Wording = string | readonly [string, string];

interface LineDef {
  /** absent for Grown-Up-only lines (endgame ideas, threats, the position summary) */
  kid?: Wording;
  /** absent means the kid wording is used */
  grownup?: Wording;
}

/** A plan with this line id shows marks and says nothing (hint step 2 outside `save`). */
export const NO_LINE: LineId = '';

const BASE: Record<string, LineDef> = {
  // Appendix B
  'game.greet': { kid: 'Hello, {name}. Which pieces do you want?', grownup: 'Which side?' },
  'game.greet.friend': { kid: 'Which pieces do you want? I will help your side.', grownup: 'Which side? I will help that side only.' },
  'game.friendWin': { kid: 'Checkmate. {side} wins.', grownup: 'Checkmate. {side} wins.' },
  'game.win': { kid: 'Checkmate. You won, {name}.', grownup: 'Checkmate. Well played.' },
  'game.loss': { kid: 'Checkmate. Good game, {name}.', grownup: 'Checkmate. Review the turning points?' },
  'game.stalemate': {
    kid: 'Stalemate. The king cannot move, so nobody wins.',
    grownup: 'Stalemate. No legal move and no check, so it is a draw.',
  },
  'game.draw': { kid: 'It is a draw. Nobody wins this time.', grownup: 'Draw.' },
  'moment.secret': { kid: 'You found a secret move today.' },
  'moment.took': { kid: 'You took a free piece. Well spotted.' },
  'moment.fixed': { kid: 'You looked again and saved your {piece}.' },
  'moment.castled': { kid: 'You castled and kept your king safe.' },
  'moment.none': { kid: 'Good game.' },
  'ask.tiles': { kid: 'Tap a question, or ask me anything.', grownup: 'Tap a question, or type one.' },
  'ask.tiles.mic': { kid: 'Tap a question, type one, or hold to talk.' },
  'ask.unheard': { kid: 'I did not hear you. Tap a question.' },
  'ask.other': { kid: 'I can help with these.', grownup: 'I can answer questions about this game.' },
  'safe.check': { kid: 'Your king is in check. Help him first.', grownup: 'You are in check. Deal with that first.' },
  'safe.free': {
    kid: 'Your {piece} is in danger. The {attacker} can take it for free.',
    grownup: 'The {piece} on {sq} is loose: {reply} wins it and nothing recaptures.',
  },
  'safe.bullied': {
    kid: 'The {attacker} can take your {piece}. Your {piece} is worth more.',
    grownup: '{reply} wins material: your {piece} is worth more than the {attacker}.',
  },
  'safe.outnumbered': {
    kid: 'More pieces attack your {piece} than protect it.',
    grownup: 'The {piece} on {sq} is attacked more times than it is defended.',
  },
  'safe.guarded': {
    kid: 'The {attacker} looks at your {piece}. Your {guard} protects it, so it is safe.',
    grownup: 'The {piece} on {sq} is attacked and adequately defended.',
  },
  'safe.clear': {
    kid: ['Nothing can take your {piece}. It is safe.', 'Your {piece} is safe. Nothing can take it.'],
    grownup: 'Nothing attacks the {piece} on {sq}.',
  },
  'safe.all.one': { kid: 'Look here. Your {piece} is in danger.', grownup: 'One loose piece: the {piece} on {sq}.' },
  'safe.all.many': {
    kid: '{count} of your pieces are in danger. Can you see them?',
    grownup: '{count} pieces are in danger. The marks show them.',
  },
  'safe.all.none': {
    kid: ['All your pieces are safe right now.', 'I checked. Every piece is safe.'],
    grownup: 'Nothing of yours can be won right now.',
  },
  'take.ask': { kid: '{opp} left a piece open. Can you find it?', grownup: 'There is a free piece. Can you see it?' },
  'take.show': { kid: 'Your {piece} can take the {victim} for free.', grownup: '{san} wins the {victim}.' },
  'take.trade': {
    kid: 'You can take the {victim}, but {opp} takes back. A fair trade.',
    grownup: '{san} is an even trade.',
  },
  'take.none': { kid: 'Nothing is free right now. Every piece is protected.', grownup: 'No capture wins material here.' },
  'why.gift': {
    kid: 'I think {opp} was not looking. Did {opp} leave something open?',
    grownup: '{san} leaves a piece loose. Look for the capture.',
  },
  'why.gave-check': { kid: '{opp} gave check. Your king has to answer.', grownup: '{san} is check.' },
  'why.took-free-piece': {
    kid: '{opp} took your {captured}. Nothing was protecting it.',
    grownup: '{san} won the {captured}, which was undefended.',
  },
  'why.traded': { kid: '{opp} traded a {piece} for your {captured}.', grownup: '{san} is an even trade.' },
  'why.took-piece': { kid: '{opp} took your {captured}.', grownup: '{san} wins material.' },
  'why.moved-out-of-danger': {
    kid: 'The {piece} was in danger. {opp} moved it away.',
    grownup: '{san} moves the attacked {piece} to safety.',
  },
  'why.attacks-free-piece': {
    kid: 'The {piece} wants your {victim}. Is your {victim} protected?',
    grownup: '{san} attacks your undefended {victim} on {sq}.',
  },
  'why.attacks-piece': {
    kid: 'The {piece} now looks at your {victim}.',
    grownup: '{san} puts pressure on the {victim} on {sq}.',
  },
  'why.guards-piece': { kid: '{opp} is protecting the {guard}.', grownup: '{san} defends the {guard}.' },
  'why.castled': {
    kid: '{opp} castled. The king is hiding behind the pawns.',
    grownup: 'Castling: the king is safer and the rook joins the game.',
  },
  'why.promoted': {
    kid: 'The pawn reached the end. It became a {promotion}.',
    grownup: 'The pawn promoted to a {promotion}.',
  },
  'why.fork': {
    kid: 'Watch out — {opp} played a fork! One piece attacks two of yours.',
    grownup: '{san} is a fork, attacking two targets at once.',
  },
  'why.pin': {
    kid: 'That is a pin! Your {victim} is pinned in front of your {behind}.',
    grownup: '{san} pins your {victim} against your {behind}.',
  },
  'why.skewer': {
    kid: 'That is a skewer! Move your {victim}, then protect your {behind}.',
    grownup: '{san} skewers your {victim} and {behind}.',
  },
  'why.discovered-attack': {
    kid: 'A discovered attack! Moving that piece opened an attack for their {behind}.',
    grownup: '{san} creates a discovered attack with the {behind}.',
  },
  'why.threatens-mate': {
    kid: 'Checkmate threat — {opp} wants to mate your king next! Block or defend!',
    grownup: '{san} threatens checkmate ({reply}). Defend or block immediately.',
  },
  'why.early-queen': {
    kid: '{opp} brought the queen out early. You can chase her while you develop!',
    grownup: '{san} brings the queen out early. Develop your pieces while chasing her.',
  },
  'why.pawn-chases-piece': {
    kid: '{opp} pushed a pawn to chase your {victim}. Move it to safety!',
    grownup: '{san} chases your {victim} with a pawn. Find a safe square.',
  },
  'why.opened-line': {
    kid: 'The {piece} stepped away to open a line for the {behind}.',
    grownup: '{san} opens the line of the {behind}.',
  },
  'why.developed': {
    kid: '{opp} developed the {piece} into the game. Keep developing your pieces too!',
    grownup: '{san} develops the {piece}.',
  },
  'why.took-centre': {
    kid: '{opp} claimed space in the center. Fight back for the center!',
    grownup: '{san} claims central space.',
  },
  'why.controls-centre': {
    kid: '{opp} is aiming at the center squares. Fight for the center too!',
    grownup: '{san} adds control over the center.',
  },
  'why.prepares-castling': {
    kid: '{opp} cleared space to castle. Think about castling your king too!',
    grownup: '{san} clears the back rank to prepare castling.',
  },
  'why.connects-rooks': {
    kid: '{opp} connected the rooks so they protect each other.',
    grownup: '{san} connects the rooks on the back rank.',
  },
  'why.rook-to-open-file': {
    kid: '{opp} placed a rook on an open file to control the lane.',
    grownup: '{san} brings the rook to an open file.',
  },
  'why.improved-piece': {
    kid: '{opp} made a quiet move with no threat. Your turn to make a plan!',
    grownup: '{san} is a quiet move with no direct threat. Improve your position.',
  },
  'winning.ahead': { kid: 'You have more pieces. Keep them safe.', grownup: 'You are ahead: {score}.' },
  'winning.even': { kid: 'It is even.', grownup: 'About equal: {score}.' },
  'winning.behind': {
    kid: '{opp} has more pieces right now. You can catch up.',
    grownup: 'You are behind: {score}.',
  },
  'hint.mate.1': { kid: 'You can win right now. Look at the other king.' },
  'hint.mate.3': { kid: 'This is checkmate.', grownup: '{san} is mate.' },
  'hint.check.1': { kid: 'Your king is in check. Where can he go?' },
  'hint.check.3': { kid: 'This gets your king out of check.', grownup: '{san} answers the check. Line: {line}.' },
  'hint.take.1': { kid: '{opp} left a piece open. Can you find it?' },
  'hint.take.3': { kid: 'Your {piece} can take it.', grownup: '{san} wins the {victim}. Line: {line} ({score}).' },
  'hint.save.1': { kid: 'One of your pieces is in danger. Can you find it?' },
  'hint.save.2': { kid: 'This one. How can you keep it safe?' },
  'hint.save.3.move': {
    kid: 'Move it here. Now it is safe.',
    grownup: '{san} saves the {piece}. Line: {line} ({score}).',
  },
  'hint.save.3.guard': {
    kid: 'Protect it with your {guard}.',
    grownup: '{san} defends the {piece}. Line: {line} ({score}).',
  },
  'hint.save.3.capture': {
    kid: 'Take the piece that attacks it.',
    grownup: '{san} removes the attacker. Line: {line} ({score}).',
  },
  'hint.best.1.develop': { kid: 'Which piece has not moved yet?' },
  'hint.best.1.other': { kid: 'Look at your {piece}. Where could it do more?' },
  'hint.best.3.castle': {
    kid: 'Castle. Your king hides behind the pawns.',
    grownup: 'Best is {san} ({score}). Line: {line}.',
  },
  'hint.best.3.develop': {
    kid: 'Bring your {piece} out. It can do more from there.',
    grownup: 'Best is {san} ({score}). Line: {line}.',
  },
  'hint.best.3.centre': {
    kid: 'This pawn takes space in the middle.',
    grownup: 'Best is {san} ({score}). Line: {line}.',
  },
  'hint.best.3.capture': { kid: 'Take it. That is a good trade.', grownup: 'Best is {san} ({score}). Line: {line}.' },
  'hint.best.3.check': { kid: 'Check. The king has to answer.', grownup: 'Best is {san} ({score}). Line: {line}.' },
  'hint.best.3.other': {
    kid: ['This is a good square for your {piece}.', 'Try your {piece} here.'],
    grownup: 'Best is {san} ({score}). Line: {line}.',
  },
  'nudge.moved': {
    kid: 'Hmm, look closely. Can anything take your {piece} there?',
    grownup: '{san} leaves the {piece} loose: {reply} wins it.',
  },
  'nudge.other': {
    kid: 'Hmm, look closely. Is your {piece} still safe?',
    grownup: 'After {san}, {reply} wins the {piece} on {sq}.',
  },
  'nudge.king': { kid: 'Hmm, look closely. Is your king safe?', grownup: '{san} allows {reply}, which is mate.' },
  'nudge.stalemate': {
    kid: 'Hmm, look closely. Can the other king still move?',
    grownup: '{san} is stalemate. The game would be drawn.',
  },
  'nudge.show.piece': { kid: 'See? The {attacker} can take it.' },
  'nudge.show.king': { kid: 'See? That would be checkmate.' },
  'nudge.show.stalemate': { kid: 'He is not in check, and he cannot move. That is a draw.' },
  // {secret} carries its own article (see secretPhrase), so "You found a fork." and
  // "That was en passant." both read as section 8.3 writes them.
  'secret.found': { kid: 'You found {secret}.' },
  'secret.seen': { kid: 'That was {secret}. Want to see how it works?' },
  'secret.pawn-close': { kid: 'A pawn is almost there.' },
  'secret.hidden': { kid: 'A secret is hiding on the board.' },
  'secret.hidden.fork': { kid: 'One of your pieces can attack two things at once.' },
  'secret.hidden.pin': { kid: 'One of your pieces can freeze another piece.' },
  'secret.hidden.discovered': { kid: 'Move one piece, and the piece behind it gives check.' },
  'explain.check': { kid: 'Check means the king is attacked. He must get safe.' },
  'explain.checkmate': { kid: 'Checkmate means the king is attacked and cannot get safe.' },
  'explain.stalemate': { kid: 'Stalemate means no move is left, and the king is not attacked.' },
  'explain.skewer': { kid: 'A skewer attacks a valuable piece so you can win the one behind it.' },
  'explain.discoveredAttack': { kid: 'A discovered attack moves one piece to uncover an attack behind it.' },
  'explain.develop': { kid: 'Developing means bringing your knights and bishops off the back row.' },
  'explain.center': { kid: 'Controlling the center gives your pieces more room to reach the whole board.' },
  'explain.trade': { kid: 'A trade swaps pieces of equal value, like a knight for a bishop.' },
  'explain.piece': { kid: 'The {piece} moves like this.' },
  'game.bestMove': { kid: 'Your best move: {chip}! {line}', grownup: 'Best move of the game: {chip}. {line}' },
  'practice.spot': { kid: 'One of your pieces is in danger. Tap it.' },
  'practice.save': { kid: 'Your {piece} is in danger. Save it.' },
  'practice.spot-save': { kid: 'Something is in danger. Save it.' },
  'practice.take': { kid: 'A piece is open. Take it for free.' },
  'practice.safe-or-not': { kid: 'Is this square safe for your {piece}?' },
  'practice.find-safe': { kid: 'Move your {piece} to a safe square.' },
  'practice.right': { kid: 'Yes. You looked first.' },
  'practice.notyet.spot': { kid: 'That one is safe. Look for one that can be taken.' },
  'practice.notyet.move': { kid: 'It can still be taken. Try again.' },
  'practice.help': { kid: 'Look along this line.' },
  'practice.own': { kid: 'This one is from your game.' },
  'practice.done': { kid: 'All five. Back to your game?' },
  'ladder.up': { kid: '{opp} would like to play you.' },
  'ladder.down': { kid: '{opp} wants a game.' },

  // Section 8.3: the six secret demos. EXPLAIN uses them for its topics too.
  'demo.castling': { kid: 'The king goes two steps. The rook jumps over him.' },
  'demo.enPassant': { kid: 'The pawn ran past. You can catch it, but only right now.' },
  'demo.promotion': { kid: 'A pawn that reaches the end becomes a new piece.' },
  'demo.fork': { kid: 'One piece attacks two things. They cannot both get away.' },
  'demo.pin': { kid: 'This piece cannot move. It is shielding the {behind}.' },
  'demo.discoveredCheck': { kid: 'This piece moved away. The one behind it gives check.' },

  // Section 8.6: endgame ideas, Grown-Up Mode only (Kid Mode gets hints only).
  'endgame.box': { grownup: 'Shrink the box, bring your king up, then mate on the edge.' },
  'endgame.passed': { grownup: 'Passed pawn on the {file}-file. Push it with support.' },
  'endgame.passed.theirs': { grownup: 'Passed pawn on the {file}-file. Blockade it.' },
  'endgame.race.inside': { grownup: 'The king is inside the square, so he catches the pawn.' },
  'endgame.race.outside': { grownup: 'The king is outside the square, so the pawn queens.' },
  'endgame.opposition': { grownup: '{side} has the opposition.' },
  'endgame.king': { grownup: 'In the endgame the king fights. Bring it to the centre.' },
  'endgame.rook-behind': { grownup: 'Rooks belong behind passed pawns.' },
  'endgame.insufficient': { grownup: 'Neither side can mate. Draw.' },

  // Answers Appendix B has no row for, written in the same voice.
  'why.none': { kid: '{opp} has not moved yet.', grownup: 'There is no opponent move to explain yet.' },
  'best.move': { grownup: 'Best is {san} ({score}). Line: {line}.' },
  'best.tactic': { grownup: 'Best is {san} ({score}), {tactic}. Line: {line}.' },
  'best.rules': { grownup: 'By counting material alone, {san} looks best. The engine is not ready.' },
  'hint.tactic': { grownup: '{san} is {tactic}. Line: {line} ({score}).' },
  'hint.rules': { grownup: 'Try {san}. The engine is not ready, so this comes from counting material alone.' },
  'threat.check': { grownup: 'You are in check from the {attacker} on {sq}.' },
  'threat.mate': { grownup: 'The threat is {reply}, which is mate.' },
  'threat.capture': { grownup: 'The threat is {reply}, winning the {piece} on {sq}.' },
  'threat.none': { grownup: 'No direct threat: nothing of yours can be won right now.' },
  'position.summary': { grownup: '{summary}' },
  'position.check': { grownup: 'You are in check.' },
  'position.opening': { grownup: 'This is the {opening}.' },
  'position.even': { grownup: 'The position is about equal ({score}).' },
  'position.eval': { grownup: 'You are {words} ({score}).' },
  'position.material.even': { grownup: 'Material is level.' },
  'position.material.ahead': { grownup: 'You are up {points} of material.' },
  'position.material.behind': { grownup: 'You are down {points} of material.' },
  'position.danger': { grownup: 'Your {piece} on {sq} can be won.' },
  'position.chance': { grownup: '{san} wins the {victim} on {sq}.' },
  'position.best': { grownup: 'Best is {san}.' },
  'position.best.tactic': { grownup: 'Best is {san}, {tactic}.' },
};

// At level 5 the opponent is Ollie himself, so lines about its moves say "I" (DESIGN.md 7.5, 7.7).
// Id `<base>.me` is the first-person kid wording; Grown-Up Mode keeps the base wording.
const FIRST_PERSON: Record<string, string> = {
  'take.ask': 'I left a piece open. Can you find it?',
  'take.trade': 'You can take the {victim}, but I take back. A fair trade.',
  'hint.take.1': 'I left a piece open. Can you find it?',
  'winning.behind': 'I have more pieces right now. You can catch up.',
  'why.none': 'I have not moved yet.',
  'why.gift': 'I was not looking. Did I leave something open?',
  'why.gave-check': 'I gave check. Your king has to answer.',
  'why.took-free-piece': 'I took your {captured}. Nothing was protecting it.',
  'why.traded': 'I traded a {piece} for your {captured}.',
  'why.took-piece': 'I took your {captured}.',
  'why.moved-out-of-danger': 'My {piece} was in danger. I moved it away.',
  'why.guards-piece': 'I am protecting the {guard}.',
  'why.castled': 'I castled. My king is hiding behind the pawns.',
  'why.developed': 'I am bringing a new piece into the game.',
  'why.took-centre': 'I want space in the middle of the board.',
  'why.improved-piece': 'That was a quiet move with no threat. Your turn to make a plan!',
};

const LINES: Record<string, LineDef> = { ...BASE };
for (const [base, kid] of Object.entries(FIRST_PERSON)) {
  const def = BASE[base];
  LINES[`${base}.me`] = def.grownup ? { kid, grownup: def.grownup } : { kid };
}

/** Returns the base line id (Ollie is always the coach on the side, talking about White and Black). */
export function opponentLineId(base: LineId, _level: number): LineId {
  return base;
}

export function hasLine(id: LineId, mode?: Mode): boolean {
  const def = LINES[id];
  if (!def) return false;
  return mode === 'kid' ? def.kid !== undefined : true;
}

/** Every line id; with a mode, only those that have a wording in that mode. */
export function lineIds(mode?: Mode): LineId[] {
  return Object.keys(LINES).filter((id) => (mode ? hasLine(id, mode) : true));
}

/** The wordings of a line in a mode (one or two). Throws for an unknown id or a missing wording. */
export function lineTemplates(id: LineId, mode: Mode): readonly string[] {
  const def = LINES[id];
  if (!def) throw new Error(`Unknown coach line id "${id}"`);
  const wording = mode === 'grownup' ? (def.grownup ?? def.kid) : def.kid;
  if (wording === undefined) throw new Error(`Coach line "${id}" has no ${mode} wording`);
  return typeof wording === 'string' ? [wording] : wording;
}

// Notation slots keep their case even at the start of a sentence ("exd5 wins the knight.").
const NOTATION_SLOTS = new Set(['san', 'reply', 'line', 'score', 'sq', 'file', 'summary']);

/**
 * Fills `{slot}` placeholders. A missing or empty value throws, so a "{...}" can never be spoken.
 * A word slot that starts a sentence is capitalised ("{count} of your pieces" -> "Two of your pieces").
 */
export function fillTemplate(template: string, slots: Readonly<Record<string, string | undefined>>): string {
  const playerName = slots.name?.trim();
  const resolved = playerName ? template : template.replace(/,\s*\{name\}/g, '');
  return resolved.replace(/\{([a-zA-Z]+)\}/g, (_match, name: string, offset: number) => {
    const value = name === 'name' ? playerName : slots[name];
    if (value === undefined || value === '') throw new Error(`Coach line slot {${name}} has no value`);
    const before = resolved.slice(0, offset);
    const startsSentence = before.trim() === '' || /[.!?]\s+$/.test(before);
    if (startsSentence && !NOTATION_SLOTS.has(name)) return value.charAt(0).toUpperCase() + value.slice(1);
    return value;
  });
}

const lastVariant = new Map<string, number>();
const glossed = new Set<string>();

/** Forget which variants were used and which terms were glossed (a new session, or a test). */
export function resetLineState(): void {
  lastVariant.clear();
  glossed.clear();
}

// Chess terms the fixed Grown-Up lines use. The gloss goes right after the matched words.
const TERM_GLOSSES: readonly [term: string, where: RegExp, gloss: string][] = [
  ['loose', /\bloose piece\b|\bloose\b/, 'undefended'],
  ['opposition', /\bopposition\b/, 'the kings face each other with one square between'],
  ['passed pawn', /\bpassed pawns?\b/i, 'no enemy pawn can block or take it'],
  ['blockade', /\bblockade it\b/i, 'put a piece right in front of it'],
];

/** Grown-Up Mode: the first time a term appears in a session it gets a short gloss (DESIGN.md 7.7). */
function glossFirstUse(text: string): string {
  let out = text;
  for (const [term, where, gloss] of TERM_GLOSSES) {
    if (glossed.has(term)) continue;
    const m = where.exec(out);
    if (!m) continue;
    glossed.add(term);
    const end = m.index + m[0].length;
    out = `${out.slice(0, end)} (${gloss})${out.slice(end)}`;
  }
  return out;
}

/**
 * The text of a line. Lines with two wordings alternate per id and mode, so the same sentence is
 * not heard twice running. `{name}` is the player's name, which the app passes in like any slot.
 * In Grown-Up Mode a chess term gets a short gloss the first time it is used in a session.
 */
export function renderLine(id: LineId, mode: Mode, slots: Readonly<Record<string, string | undefined>> = {}): string {
  const variants = lineTemplates(id, mode);
  const key = `${mode}:${id}`;
  const index = ((lastVariant.get(key) ?? -1) + 1) % variants.length;
  lastVariant.set(key, index);
  const text = fillTemplate(variants[index], slots);
  return mode === 'grownup' ? glossFirstUse(text) : text;
}

const COUNT_WORDS = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
];

/** The `{count}` slot is a word: two, three. */
export function countWord(n: number): string {
  return COUNT_WORDS[n] ?? String(n);
}

/** Badge and tray names of the six secrets. */
export const SECRET_NAME: Record<SecretKind, string> = {
  castling: 'Castling',
  enPassant: 'En passant',
  promotion: 'Promotion',
  fork: 'Fork',
  pin: 'Pin',
  discoveredCheck: 'Discovered check',
};

const SECRET_PHRASE: Record<SecretKind, string> = {
  castling: 'castling',
  enPassant: 'en passant',
  promotion: 'a promotion',
  fork: 'a fork',
  pin: 'a pin',
  discoveredCheck: 'a discovered check',
};

/** The `{secret}` slot for secret.found and secret.seen, with its article where English needs one. */
export function secretPhrase(kind: SecretKind): string {
  return SECRET_PHRASE[kind];
}

const TACTIC_TERMS: Record<MotifKind, { term: string; gloss: string }> = {
  fork: { term: 'a fork', gloss: 'one piece attacks two at once' },
  pin: { term: 'a pin', gloss: 'the piece in front cannot move without exposing the king' },
  pinToPiece: { term: 'a pin', gloss: 'moving the piece in front would expose a more valuable one' },
  skewer: { term: 'a skewer', gloss: 'a line attack through one piece onto another' },
  discoveredCheck: { term: 'a discovered check', gloss: 'a piece steps away and the one behind it gives check' },
  doubleCheck: { term: 'a double check', gloss: 'two pieces give check at once' },
  discoveredAttack: { term: 'a discovered attack', gloss: 'a piece steps away and opens an attack behind it' },
  castling: { term: 'castling', gloss: 'the king steps two squares and the rook jumps over him' },
  enPassant: { term: 'en passant', gloss: 'a pawn takes a pawn that just ran past it' },
  promotion: { term: 'a promotion', gloss: 'a pawn on the last rank becomes a new piece' },
};

/**
 * A tactic's name for Grown-Up lines, with its article. The first time a term is used in a
 * session it carries a short gloss in brackets (DESIGN.md 7.7).
 */
export function tacticPhrase(kind: MotifKind): string {
  const { term, gloss } = TACTIC_TERMS[kind];
  if (glossed.has(term)) return term;
  glossed.add(term);
  return `${term} (${gloss})`;
}

/** Engine score in pawns to one decimal from the player's side: "+0.4", "-1.2", "0.0", "mate in 3". */
export function formatScore(cp: number): string {
  if (Math.abs(cp) >= 9000) {
    const moves = Math.max(1, Math.round((10000 - Math.abs(cp)) / 10));
    return cp > 0 ? `mate in ${moves}` : `mated in ${moves}`;
  }
  const pawns = Math.round(cp / 10) / 10;
  if (pawns === 0) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export type ScoreSide = 'ahead' | 'even' | 'behind';

/**
 * Grown-Up score words (DESIGN.md 7.5): under 0.5 equal, to 1.5 slightly better, to 4 clearly
 * better, above that winning. The words are from the player's side.
 */
export function scoreWords(cp: number): { side: ScoreSide; words: string } {
  if (Math.abs(cp) >= 9000) return cp > 0 ? { side: 'ahead', words: 'winning' } : { side: 'behind', words: 'losing' };
  const pawns = Math.abs(cp) / 100;
  if (pawns < 0.5) return { side: 'even', words: 'about equal' };
  const ahead = cp > 0;
  const words =
    pawns <= 1.5
      ? ahead
        ? 'slightly better'
        : 'slightly worse'
      : pawns <= 4
        ? ahead
          ? 'clearly better'
          : 'clearly worse'
        : ahead
          ? 'winning'
          : 'losing';
  return { side: ahead ? 'ahead' : 'behind', words };
}
