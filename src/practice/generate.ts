// The Protect Your Pieces recipe and its rule checks (DESIGN.md 8.4). Pure and seeded: one seed always
// gives one position, so the worker, the build script and the tests agree.
import type { Chess, Move } from 'chess.js';
import { threatsIn } from '../chess/exchange';
import { mulberry32 } from '../chess/rng';
import type { Rng } from '../chess/rng';
import { fileIndex, flipTurn, kingSquare, opposite, parseUci, playUci, rankIndex, squareAt, tryLoad } from '../chess/rules';
import { PIECE_VALUE } from '../chess/types';
import type { Color, PieceSymbol, Square } from '../chess/types';
import { TAKE_MIN_GAIN, dangerSquares, playMove, savesEverything, scoredCaptures } from './check';
import { TIERS } from './types';
import type { NudgeSample, PracticePosition, PracticeType, Tier } from './types';

/** Tries per position before giving up (the lab's worst case was 429). */
export const MAX_TRIES = 600;
/** The piece to save is worth at least a minor piece. */
export const MIN_SAVE_GAIN = 3;

export interface GenerateRequest {
  type: PracticeType;
  tier: Tier;
  seed: number;
  maxTries?: number;
}

export interface GenerateResult {
  position: PracticePosition | null;
  /** candidates looked at, including the one returned */
  tries: number;
}

/** A rule-checked position for one type and tier, or null after MAX_TRIES candidates. */
export function generatePosition(req: GenerateRequest): PracticePosition | null {
  return generate(req).position;
}

export function generate(req: GenerateRequest): GenerateResult {
  const rng = mulberry32(req.seed);
  const maxTries = req.maxTries ?? MAX_TRIES;
  const lean = attackedSide(req.type);
  for (let tries = 1; tries <= maxTries; tries++) {
    const fen = randomFen(rng, req.tier, lean);
    const position = fen ? buildPosition(fen, req.type, req.tier, rng) : null;
    if (position) return { position, tries };
  }
  return { position: null, tries: maxTries };
}

/** The side whose piece the type is about: white's for the save family, black's for Take. */
function attackedSide(type: PracticeType): Color | null {
  if (type === 'take') return 'b';
  return type === 'spot' || type === 'save' || type === 'spot-save' ? 'w' : null;
}

/** Re-validates a position from its FEN with every rule of its type and tier. */
export function ruleCheck(position: PracticePosition): boolean {
  if (!TIERS.includes(position.tier)) return false;
  const chess = tryLoad(position.fen);
  if (!chess || !playable(chess)) return false;
  const own = position.fromOwnGame === true;
  if (!own && chess.turn() !== 'w') return false;
  const them = swapped(chess);
  if (!them || !sameSquares(position.inDanger, victimsOf(them))) return false;
  const tier = own ? null : position.tier;
  switch (position.type) {
    case 'spot':
    case 'save':
    case 'spot-save': {
      const victim = saveVictim(chess, them, tier);
      if (!victim) return false;
      return position.type === 'save' ? position.piece === victim : position.piece === undefined;
    }
    case 'take':
      return tier !== null && position.piece === undefined && takeVictim(chess, them, tier) !== null;
    case 'find-safe':
      return (
        position.piece !== undefined &&
        position.shownMove === undefined &&
        (own || quietBesides(position.inDanger, position.piece)) &&
        pieceFacts(chess, position.piece, tier) !== null
      );
    case 'safe-or-not': {
      const { piece, shownMove, answerSafe } = position;
      if (!piece || !shownMove || shownMove.from !== piece || typeof answerSafe !== 'boolean') return false;
      if (!own && !quietBesides(position.inDanger, piece)) return false;
      const facts = pieceFacts(chess, piece, tier);
      const shown = facts?.landings.find((l) => l.move.to === shownMove.to);
      return !!facts && !!shown && shown.safe === answerSafe && shownFits(shown, facts, tier);
    }
  }
}

/**
 * A position from his own game (DESIGN.md 8.4 "His own games"), or null when the nudge cannot make a
 * fair one. When the moved piece was the one in danger: Find the safe square for that piece, before
 * the move. Otherwise, or when that does not work: Save, on the position after the move with his turn
 * given back. Own-game positions keep his colours and skip the tier rules.
 */
export function ownGamePosition(sample: NudgeSample): PracticePosition | null {
  const parts = parseUci(sample.move);
  const before = tryLoad(sample.fenBefore);
  if (!parts || !before) return null;
  const id = ownId(sample);
  if (sample.victim === parts.to) {
    const findSafe: PracticePosition = {
      id,
      fen: sample.fenBefore,
      type: 'find-safe',
      tier: 1,
      inDanger: dangerSquares(sample.fenBefore),
      piece: parts.from,
      fromOwnGame: true,
    };
    if (ruleCheck(findSafe)) return findSafe;
  }
  if (!playUci(before, sample.move)) return null;
  const fen = flipTurn(before.fen());
  if (!fen) return null;
  const inDanger = dangerSquares(fen);
  if (inDanger.length !== 1) return null;
  const save: PracticePosition = { id, fen, type: 'save', tier: 1, inDanger, piece: inDanger[0], fromOwnGame: true };
  return ruleCheck(save) ? save : null;
}

/** The id of the position a pool entry becomes. */
export function ownId(sample: NudgeSample): string {
  return `own-${hash(`${sample.fenBefore}|${sample.move}`)}`;
}

/** The same position and question always get the same id. */
export function positionId(p: Pick<PracticePosition, 'type' | 'fen' | 'piece' | 'shownMove'>): string {
  const shown = p.shownMove ? p.shownMove.from + p.shownMove.to : '';
  return `${p.type}-${hash(`${p.fen}|${p.piece ?? ''}|${shown}`)}`;
}

// ---------------------------------------------------------------- the recipe

const MINOR_AND_ROOK: readonly PieceSymbol[] = ['n', 'b', 'r'];
const WITH_QUEEN: readonly PieceSymbol[] = ['n', 'b', 'r', 'q'];
/** How often the intended victim and decoy are drawn toward a fitting square instead of a random one. */
const PULL_VICTIM = 0.75;
const PULL_DECOY = 0.6;

/**
 * One candidate board, white to move. Kings on ranks 1-2 and 7-8; 3 to 5 pawns a side on ranks 2-4 and
 * 5-7, one per file; 2 or 3 pieces a side (a queen from tier 3), white's on ranks 1-5, black's on 4-8.
 * Null when a piece found no empty square.
 *
 * `lean` names the side whose piece the type is about. Its pieces go down last, and its first piece
 * (and, where the tier wants a decoy, its second) is usually drawn to a square the other side already
 * attacks in the way the tier asks for. At tier 2 the other side always has a knight; at tier 4 the
 * first piece is a rook or queen, the only pieces a cheaper attacker still wins 3 points from. Every
 * square stays inside the recipe; the bias only cuts the tries for the rarer tiers.
 */
function randomFen(rng: Rng, tier: Tier, lean: Color | null = null): string | null {
  const board: (string | null)[] = new Array<string | null>(64).fill(null); // index: rank * 8 + file
  const int = (n: number): number => Math.floor(rng() * n);
  const place = (letter: string, lowRank: number, highRank: number, file?: number, prefer?: (s: Square) => boolean): boolean => {
    if (prefer) {
      const fitting: number[] = [];
      for (let r = lowRank; r <= highRank; r++) {
        for (let f = 0; f < 8; f++) {
          const sq = squareAt(f, r);
          if (board[r * 8 + f] === null && sq && prefer(sq)) fitting.push(r * 8 + f);
        }
      }
      if (fitting.length > 0) {
        board[fitting[int(fitting.length)]] = letter;
        return true;
      }
    }
    for (let i = 0; i < 32; i++) {
      const index = (lowRank + int(highRank - lowRank + 1)) * 8 + (file ?? int(8));
      if (board[index] === null) {
        board[index] = letter;
        return true;
      }
    }
    return false;
  };
  if (!place('K', 0, 1) || !place('k', 6, 7)) return null;
  for (const white of [true, false]) {
    const files = shuffle([0, 1, 2, 3, 4, 5, 6, 7], rng).slice(0, 3 + int(3));
    for (const file of files) {
      if (!place(white ? 'P' : 'p', white ? 1 : 4, white ? 3 : 6, file)) return null;
    }
  }
  const kinds = tier >= 3 ? WITH_QUEEN : MINOR_AND_ROOK;
  const sides: Color[] = lean === 'w' ? ['b', 'w'] : ['w', 'b'];
  for (const side of sides) {
    const pieces: PieceSymbol[] = [];
    const count = 2 + int(2);
    for (let i = 0; i < count; i++) {
      const kind = kinds[int(kinds.length)];
      pieces.push(kind === 'q' && pieces.includes('q') ? MINOR_AND_ROOK[int(3)] : kind);
    }
    if (lean !== null && side !== lean && tier === 2 && !pieces.includes('n')) pieces[0] = 'n';
    if (side === lean && tier === 4 && pieces[0] !== 'r' && pieces[0] !== 'q') {
      pieces[0] = pieces.includes('q') || int(2) === 0 ? 'r' : 'q';
    }
    const partial = side === lean ? tryLoad(`${placement(board)} w - - 0 1`) : null;
    for (let i = 0; i < pieces.length; i++) {
      let prefer: ((s: Square) => boolean) | undefined;
      if (partial && i === 0 && rng() < PULL_VICTIM) prefer = victimSquare(partial, side, tier);
      else if (partial && i === 1 && wantsDecoy(lean === 'b', tier) && rng() < PULL_DECOY) prefer = decoySquare(partial, side);
      const letter = side === 'w' ? pieces[i].toUpperCase() : pieces[i];
      if (!place(letter, side === 'w' ? 0 : 3, side === 'w' ? 4 : 7, undefined, prefer)) return null;
    }
  }
  return `${placement(board)} w - - 0 1`;
}

/** Take wants a decoy from tier 2, the save family only at tier 5. */
function wantsDecoy(take: boolean, tier: Tier): boolean {
  return take ? tier >= 2 : tier === 5;
}

/** A square where a piece of `side` would be attacked the way the tier asks (on the board so far). */
function victimSquare(partial: Chess, side: Color, tier: Tier): (s: Square) => boolean {
  const enemy = opposite(side);
  return (s) => {
    const from = partial.attackers(s, enemy);
    if (from.length === 0) return false;
    const guarded = partial.isAttacked(s, side);
    const kind = (f: Square): PieceSymbol | undefined => partial.get(f)?.type;
    switch (tier) {
      case 1:
        return !guarded && from.every((f) => distance(f, s) === 1);
      case 2:
        return !guarded && from.every((f) => kind(f) === 'n');
      case 3:
        return !guarded && from.every((f) => isLinePiece(kind(f) ?? 'p') && distance(f, s) >= 3);
      case 4:
        return guarded;
      case 5:
        return true;
    }
  };
}

/** A square where a piece of `side` would be attacked and guarded. */
function decoySquare(partial: Chess, side: Color): (s: Square) => boolean {
  return (s) => partial.isAttacked(s, opposite(side)) && partial.isAttacked(s, side);
}

function placement(board: readonly (string | null)[]): string {
  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const piece = board[rank * 8 + file];
      if (!piece) {
        empty++;
        continue;
      }
      if (empty) row += String(empty);
      empty = 0;
      row += piece;
    }
    rows.push(empty ? row + String(empty) : row);
  }
  return rows.join('/');
}

function buildPosition(fen: string, type: PracticeType, tier: Tier, rng: Rng): PracticePosition | null {
  const chess = tryLoad(fen);
  if (!chess || !playable(chess)) return null;
  const them = swapped(chess);
  if (!them) return null;
  switch (type) {
    case 'spot':
    case 'save':
    case 'spot-save': {
      const victim = saveVictim(chess, them, tier);
      if (!victim) return null;
      return withId({ fen, type, tier, inDanger: [victim], ...(type === 'save' ? { piece: victim } : {}) });
    }
    case 'take':
      return takeVictim(chess, them, tier) ? withId({ fen, type, tier, inDanger: [] }) : null;
    case 'find-safe':
    case 'safe-or-not': {
      const inDanger = victimsOf(them);
      if (inDanger.length > 1) return null;
      for (const square of pieceOrder(chess, rng)) {
        if (!quietBesides(inDanger, square)) continue;
        const facts = pieceFacts(chess, square, tier);
        if (!facts) continue;
        if (type === 'find-safe') return withId({ fen, type, tier, inDanger, piece: square });
        const shown = chooseShown(facts, tier, rng);
        if (!shown) continue;
        return withId({
          fen,
          type,
          tier,
          inDanger,
          piece: square,
          shownMove: { from: shown.move.from, to: shown.move.to },
          answerSafe: shown.safe,
        });
      }
      return null;
    }
  }
}

function withId(p: Omit<PracticePosition, 'id'>): PracticePosition {
  return { id: positionId(p), ...p };
}

// ---------------------------------------------------------------- rule checks

/** The FEN loads, no king is in check, the game is not over. */
function playable(chess: Chess): boolean {
  if (chess.inCheck() || chess.isGameOver()) return false;
  const other = kingSquare(chess, opposite(chess.turn()));
  return other !== null && !chess.isAttacked(other, chess.turn());
}

/** The same position with the other side to move and en passant cleared. Callers have ruled out check. */
function swapped(chess: Chess): Chess | null {
  const parts = chess.fen().split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  return tryLoad(parts.join(' '));
}

/** Squares of the pieces the side to move in `chess` could win now. */
function victimsOf(chess: Chess): Square[] {
  return [...new Set(threatsIn(chess).map((t) => t.victimSquare))];
}

interface Attacker {
  square: Square;
  piece: PieceSymbol;
}

/** What the side to move could win on one square, and how. */
interface SquareDanger {
  square: Square;
  victim: PieceSymbol;
  /** distinct pieces with a legal capture onto the square */
  attackers: Attacker[];
  /** the best capture gain, 0 when none wins */
  gain: number;
  /** pieces that could take back after the cheapest capture */
  guards: number;
}

function squareDanger(chess: Chess, square: Square): SquareDanger | null {
  const target = chess.get(square);
  if (!target) return null;
  const caps = scoredCaptures(chess, square);
  const attackers: Attacker[] = [];
  for (const { move } of caps) {
    if (!attackers.some((a) => a.square === move.from)) attackers.push({ square: move.from, piece: move.piece });
  }
  let guards = 0;
  if (caps.length > 0) {
    // the cheapest capture, as in the exchange calculation
    const cheapest = caps.reduce((a, b) => (PIECE_VALUE[b.move.piece] < PIECE_VALUE[a.move.piece] ? b : a)).move;
    playMove(chess, cheapest);
    guards = new Set(scoredCaptures(chess, square).map((c) => c.move.from)).size;
    chess.undo();
  }
  return { square, victim: target.type, attackers, gain: Math.max(0, caps[0]?.gain ?? 0), guards };
}

function distance(a: Square, b: Square): number {
  return Math.max(Math.abs(fileIndex(a) - fileIndex(b)), Math.abs(rankIndex(a) - rankIndex(b)));
}

const isLinePiece = (p: PieceSymbol): boolean => p === 'b' || p === 'r' || p === 'q';

/**
 * The tier rules (DESIGN.md 8.4). 1: every attacker is a pawn or stands next to the piece. 2: every
 * attacker is a knight. 3: every attacker is a bishop, rook or queen at least 3 squares away. Tiers 1-3
 * are about seeing the attacker, so the piece is free there. 4: the piece is guarded, yet lost: guarded
 * once and attacked twice, or attacked by a cheaper piece. 5: any danger (the decoy rule makes it hard).
 */
function fitsTier(d: SquareDanger, tier: Tier): boolean {
  if (d.attackers.length === 0 || d.gain < 1) return false;
  const free = d.gain >= PIECE_VALUE[d.victim];
  switch (tier) {
    case 1:
      return free && d.attackers.every((a) => a.piece === 'p' || distance(a.square, d.square) === 1);
    case 2:
      return free && d.attackers.every((a) => a.piece === 'n');
    case 3:
      return free && d.attackers.every((a) => isLinePiece(a.piece) && distance(a.square, d.square) >= 3);
    case 4:
      return (
        !free &&
        ((d.guards === 1 && d.attackers.length === 2) ||
          d.attackers.some((a) => PIECE_VALUE[a.piece] < PIECE_VALUE[d.victim]))
      );
    case 5:
      return true;
  }
}

/** Knights, bishops, rooks and queens of the side not to move that are attacked but cannot be won. */
function decoys(chess: Chess, except: Square): SquareDanger[] {
  const owner = opposite(chess.turn());
  const out: SquareDanger[] = [];
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color !== owner || p.type === 'p' || p.type === 'k' || p.square === except) continue;
      const d = squareDanger(chess, p.square);
      if (d && d.attackers.length > 0 && d.gain < 1) out.push(d);
    }
  }
  return out;
}

/**
 * Save, Spot, Spot and save: the one piece of the player in danger, or null. Generated positions
 * (`tier` set): the player can win nothing, the piece is not a pawn and is worth >= 3, the attacker
 * fits the tier, and a second attacked-but-guarded piece (the decoy) is there exactly at tier 5.
 * Always: exactly one piece in danger and at least one saving move.
 */
function saveVictim(chess: Chess, them: Chess, tier: Tier | null): Square | null {
  if (tier !== null && threatsIn(chess).length > 0) return null;
  const threats = threatsIn(them);
  const victims = [...new Set(threats.map((t) => t.victimSquare))];
  if (victims.length !== 1) return null;
  const victim = victims[0];
  if (tier !== null) {
    if (threats[0].victimPiece === 'p' || threats[0].gain < MIN_SAVE_GAIN) return null;
    const d = squareDanger(them, victim);
    if (!d || !fitsTier(d, tier)) return null;
    if (decoys(them, victim).length > 0 !== (tier === 5)) return null;
  }
  return hasSavingMove(chess, victim) ? victim : null;
}

function hasSavingMove(chess: Chess, victim: Square): boolean {
  const moves = chess.moves({ verbose: true });
  // the piece's own moves are the likeliest saves, so try them first
  moves.sort((a, b) => Number(b.from === victim) - Number(a.from === victim));
  return moves.some((m) => savesEverything(chess, m));
}

/**
 * Take: none of the player's pieces is in danger, and the player has exactly one capture that wins
 * anything, worth 3 or more. Its target fits the tier. Tier 1 has no decoy; from tier 2 a guarded decoy
 * (attacked, but taking it wins nothing) is on the board; at tier 5 the decoy is worth at least as
 * much as the free piece.
 */
function takeVictim(chess: Chess, them: Chess, tier: Tier): Square | null {
  if (threatsIn(them).length > 0) return null;
  const threats = threatsIn(chess);
  if (threats.length !== 1 || threats[0].gain < TAKE_MIN_GAIN) return null;
  const d = squareDanger(chess, threats[0].victimSquare);
  if (!d || !fitsTier(d, tier)) return null;
  const bait = decoys(chess, d.square);
  if (tier === 1 ? bait.length > 0 : bait.length === 0) return null;
  if (tier === 5 && !bait.some((b) => PIECE_VALUE[b.victim] >= PIECE_VALUE[d.victim])) return null;
  return d.square;
}

interface Landing {
  move: Move;
  danger: SquareDanger;
  safe: boolean;
  attacked: boolean;
}

interface PieceFacts {
  landings: Landing[];
  /** unsafe squares whose danger fits the tier */
  traps: Landing[];
  /** safe squares that are attacked but properly guarded */
  decoys: Landing[];
}

/**
 * Find the safe square and Safe or not: a knight, bishop, rook or queen of the player with at least 3
 * legal squares, at least one safe and one not. At least one unsafe square fits the tier; at tier 5 a
 * safe square is also attacked but properly guarded. `tier` null (own game): no tier rule.
 */
function pieceFacts(chess: Chess, square: Square, tier: Tier | null): PieceFacts | null {
  const piece = chess.get(square);
  if (!piece || piece.color !== chess.turn() || piece.type === 'p' || piece.type === 'k') return null;
  const landings: Landing[] = [];
  for (const move of chess.moves({ verbose: true, square })) {
    playMove(chess, move);
    const danger = squareDanger(chess, move.to);
    chess.undo();
    if (danger) landings.push({ move, danger, safe: danger.gain < 1, attacked: danger.attackers.length > 0 });
  }
  if (landings.length < 3) return null;
  const unsafe = landings.filter((l) => !l.safe);
  if (unsafe.length === 0 || unsafe.length === landings.length) return null;
  const traps = tier === null || tier === 5 ? unsafe : unsafe.filter((l) => fitsTier(l.danger, tier));
  const decoySquares = landings.filter((l) => l.safe && l.attacked);
  if (traps.length === 0 || (tier === 5 && decoySquares.length === 0)) return null;
  return { landings, traps, decoys: decoySquares };
}

/**
 * Generated Find the safe square and Safe or not positions keep the board quiet: nothing of his is in
 * danger except, at most, the piece the question is about. A second hanging piece would pull his eye
 * away from the question.
 */
function quietBesides(inDanger: readonly Square[], piece: Square): boolean {
  return inDanger.every((s) => s === piece);
}

/** Safe or not: an unsafe shown square is a trap of the tier; a safe one is untouched at tiers 1-3, attacked at 4-5. */
function shownFits(shown: Landing, facts: PieceFacts, tier: Tier | null): boolean {
  if (!shown.safe) return facts.traps.includes(shown);
  if (tier === null) return true;
  return tier >= 4 ? shown.attacked : !shown.attacked;
}

function chooseShown(facts: PieceFacts, tier: Tier, rng: Rng): Landing | null {
  const safe = facts.landings.filter((l) => l.safe && shownFits(l, facts, tier));
  const wantSafe = rng() < 0.5;
  const first = wantSafe ? safe : facts.traps;
  const pool = first.length > 0 ? first : wantSafe ? facts.traps : safe;
  return pool.length > 0 ? pool[Math.floor(rng() * pool.length)] : null;
}

/** The player's knights, bishops, rooks and queens in a seeded order; a piece the line names unambiguously first. */
function pieceOrder(chess: Chess, rng: Rng): Square[] {
  const mine: { square: Square; type: PieceSymbol }[] = [];
  for (const row of chess.board()) {
    for (const p of row) {
      if (p && p.color === chess.turn() && p.type !== 'p' && p.type !== 'k') mine.push({ square: p.square, type: p.type });
    }
  }
  const twin = (t: PieceSymbol): number => (mine.filter((p) => p.type === t).length > 1 ? 1 : 0);
  return shuffle(mine, rng)
    .sort((a, b) => twin(a.type) - twin(b.type))
    .map((p) => p.square);
}

// ---------------------------------------------------------------- small helpers

function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function sameSquares(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((s) => b.includes(s));
}

/** FNV-1a, base 36: short stable ids. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
