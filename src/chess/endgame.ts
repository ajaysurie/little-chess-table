// Endgame ideas for Grown-Up Mode (DESIGN.md 8.6). Each idea carries the squares for its marks and a
// line key. An idea that implies a move is offered only when that move is in the engine's top 3 lines
// within 80 cp, so those ideas need the lines for this position with the player to move.
import { Chess } from 'chess.js';
import type { Color, EngineLine, PieceSymbol, Square } from './types';
import { PIECE_VALUE } from './types';
import { between, inTopLines } from './motifs';
import { fileIndex, kingSquare, opposite, rankIndex, squareAt, tryLoad, uciOf } from './rules';

export type EndgameIdeaKind =
  | 'box'
  | 'passed-pawn'
  | 'pawn-square'
  | 'opposition'
  | 'king-centre'
  | 'rook-behind'
  | 'insufficient';

export type EndgameLineId =
  | 'endgame.box'
  | 'endgame.passed'
  | 'endgame.passed.theirs'
  | 'endgame.square.inside'
  | 'endgame.square.outside'
  | 'endgame.opposition'
  | 'endgame.king-centre'
  | 'endgame.rook-behind'
  | 'endgame.insufficient';

/** The lines of section 8.6, written out. Slots: {file} (a letter), {side} (White or Black). */
export const ENDGAME_LINES: Readonly<Record<EndgameLineId, string>> = {
  'endgame.box': 'Shrink the box, bring your king up, then mate on the edge.',
  'endgame.passed': 'Passed pawn on the {file}-file. Push it with support.',
  'endgame.passed.theirs': 'Passed pawn on the {file}-file. Blockade it.',
  'endgame.square.inside': 'The king is inside the square, so he catches the pawn.',
  'endgame.square.outside': 'The king is outside the square, so the pawn queens.',
  'endgame.opposition': '{side} has the opposition.',
  'endgame.king-centre': 'In the endgame the king fights. Bring it to the centre.',
  'endgame.rook-behind': 'Rooks belong behind passed pawns.',
  'endgame.insufficient': 'Neither side can mate. Draw.',
};

export interface EndgameIdea {
  kind: EndgameIdeaKind;
  lineId: EndgameLineId;
  slots: Record<string, string>;
  /** the side the idea is about: the player for its own plans, the pawn's owner for a race, the holder of the opposition */
  side: Color;
  /** squares for a sage outline: the box the lone king is held in, or the square of the pawn */
  box?: Square[];
  /** idea arrow */
  arrow?: { from: Square; to: Square };
  /** guard line between the kings (opposition) */
  guard?: { from: Square; to: Square };
  /** the move the idea implies (UCI); present only when the engine's top lines contain it */
  move?: string;
}

/** Piece points without pawns and kings: knight 3, bishop 3, rook 5, queen 9. */
export function piecePoints(chess: Chess, color: Color): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const p of row) {
      if (p && p.color === color && p.type !== 'k' && p.type !== 'p') total += PIECE_VALUE[p.type];
    }
  }
  return total;
}

function queenCount(chess: Chess): number {
  return chess.findPiece({ type: 'q', color: 'w' }).length + chess.findPiece({ type: 'q', color: 'b' }).length;
}

/** Endgame by material: no queens on the board, or 13 points or fewer of pieces on each side. */
export function isEndgameMaterial(chess: Chess): boolean {
  return queenCount(chess) === 0 || (piecePoints(chess, 'w') <= 13 && piecePoints(chess, 'b') <= 13);
}

function piecesOf(chess: Chess, color: Color): { square: Square; type: PieceSymbol }[] {
  const out: { square: Square; type: PieceSymbol }[] = [];
  for (const row of chess.board()) {
    for (const p of row) if (p && p.color === color) out.push({ square: p.square, type: p.type });
  }
  return out;
}

function onlyKingsAndPawns(chess: Chess): boolean {
  return chess.board().every((row) => row.every((p) => !p || p.type === 'k' || p.type === 'p'));
}

const forward = (c: Color): number => (c === 'w' ? 1 : -1);
const lastRank = (c: Color): number => (c === 'w' ? 7 : 0);
const startRank = (c: Color): number => (c === 'w' ? 1 : 6);

/** No enemy pawn ahead of it on its own file or the two beside it. */
export function isPassedPawn(chess: Chess, square: Square): boolean {
  const pawn = chess.get(square);
  if (!pawn || pawn.type !== 'p') return false;
  const dir = forward(pawn.color);
  for (let df = -1; df <= 1; df++) {
    for (let r = rankIndex(square) + dir; r >= 0 && r <= 7; r += dir) {
      const sq = squareAt(fileIndex(square) + df, r);
      const p = sq ? chess.get(sq) : undefined;
      if (p && p.type === 'p' && p.color !== pawn.color) return false;
    }
  }
  return true;
}

/** Passed pawns of one side, most advanced first. */
function passedPawns(chess: Chess, color: Color): Square[] {
  return chess
    .findPiece({ type: 'p', color })
    .filter((sq) => isPassedPawn(chess, sq))
    .sort((a, b) => forward(color) * (rankIndex(b) - rankIndex(a)));
}

/** Squares ahead of a pawn on its file, nearest first, up to its last rank. */
function pawnPath(square: Square, color: Color): Square[] {
  const out: Square[] = [];
  for (let r = rankIndex(square) + forward(color); r >= 0 && r <= 7; r += forward(color)) {
    const sq = squareAt(fileIndex(square), r);
    if (sq) out.push(sq);
  }
  return out;
}

function kingSteps(a: Square, b: Square): number {
  return Math.max(Math.abs(fileIndex(a) - fileIndex(b)), Math.abs(rankIndex(a) - rankIndex(b)));
}

/** King steps from the nearest of d4, e4, d5, e5. */
function centreDistance(sq: Square): number {
  const f = fileIndex(sq);
  const r = rankIndex(sq);
  return Math.max(Math.max(3 - f, f - 4, 0), Math.max(3 - r, r - 4, 0));
}

/** Squares the lone king can still reach: king steps over squares the strong side neither holds nor attacks. */
function boxSquares(chess: Chess, lone: Color, strong: Color): Square[] {
  const king = kingSquare(chess, lone);
  if (!king) return [];
  const board = new Chess(chess.fen());
  board.remove(king);
  const seen = new Set<Square>([king]);
  const queue: Square[] = [king];
  while (queue.length > 0) {
    const sq = queue.shift() as Square;
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        const next = squareAt(fileIndex(sq) + df, rankIndex(sq) + dr);
        if (!next || seen.has(next) || board.get(next) || board.isAttacked(next, strong)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen];
}

/**
 * The square of the pawn, sized so that "inside" means the king catches it: the defending king must be
 * within N king steps of the promotion square, where N is the pawn's moves to promote (the first
 * two-step counts as one move), plus one when the defender is to move. Drawn toward the defending king.
 */
function pawnSquare(chess: Chess, pawn: Square, owner: Color): { squares: Square[]; inside: boolean } | null {
  const defender = opposite(owner);
  const king = kingSquare(chess, defender);
  const promo = squareAt(fileIndex(pawn), lastRank(owner));
  if (!king || !promo) return null;
  let moves = Math.abs(lastRank(owner) - rankIndex(pawn));
  if (rankIndex(pawn) === startRank(owner)) moves -= 1;
  const n = moves + (chess.turn() === defender ? 1 : 0);
  const side = fileIndex(king) >= fileIndex(pawn) ? 1 : -1;
  const squares: Square[] = [];
  for (let df = 0; df <= n; df++) {
    for (let dr = 0; dr <= n; dr++) {
      const sq = squareAt(fileIndex(pawn) + side * df, lastRank(owner) - forward(owner) * dr);
      if (sq) squares.push(sq);
    }
  }
  return { squares, inside: kingSteps(king, promo) <= n };
}

/**
 * Endgame ideas for `player` in this position: empty outside the endgame, and only the insufficient-
 * material line when neither side can mate. `lines` are the engine's lines for `fen`, best first; ideas
 * that imply a move use them only when the player is on move.
 */
export function endgameIdeas(fen: string, player: Color, lines?: readonly EngineLine[]): EndgameIdea[] {
  const chess = tryLoad(fen);
  if (!chess) return [];
  if (chess.isInsufficientMaterial()) {
    return [{ kind: 'insufficient', lineId: 'endgame.insufficient', slots: {}, side: player }];
  }
  const other = opposite(player);
  const myLines = chess.turn() === player && lines && lines.length > 0 ? lines : undefined;
  const legal = new Set(myLines ? chess.moves({ verbose: true }).map(uciOf) : []);
  /** The first of the engine's top 3 lines (within 80 cp) whose move passes the test. */
  const confirmed = (test: (from: Square, to: Square) => boolean): string | undefined =>
    myLines
      ?.slice(0, 3)
      .map((l) => l.uci)
      .find((uci) => legal.has(uci) && inTopLines(uci, myLines) && test(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square));
  const ideas: EndgameIdea[] = [];

  // the box: king and queen, or king and rook, against a lone king
  const helpers = piecesOf(chess, player).filter((p) => p.type !== 'k');
  const loneKing = piecesOf(chess, other).length === 1;
  if (loneKing && helpers.length === 1 && (helpers[0].type === 'q' || helpers[0].type === 'r')) {
    ideas.push({ kind: 'box', lineId: 'endgame.box', slots: {}, side: player, box: boxSquares(chess, other, player) });
  }

  if (onlyKingsAndPawns(chess)) {
    // a pawn race: the square of each passed pawn
    for (const owner of [player, other]) {
      for (const pawn of passedPawns(chess, owner)) {
        const sq = pawnSquare(chess, pawn, owner);
        if (!sq) continue;
        ideas.push({
          kind: 'pawn-square',
          lineId: sq.inside ? 'endgame.square.inside' : 'endgame.square.outside',
          slots: { file: pawn[0] },
          side: owner,
          box: sq.squares,
        });
      }
    }
    // the opposition: kings facing with one square between; the side not to move has it
    const wk = kingSquare(chess, 'w');
    const bk = kingSquare(chess, 'b');
    if (wk && bk) {
      const df = Math.abs(fileIndex(wk) - fileIndex(bk));
      const dr = Math.abs(rankIndex(wk) - rankIndex(bk));
      if ((df === 0 && dr === 2) || (df === 2 && dr === 0)) {
        const holder = opposite(chess.turn());
        const guard = holder === 'w' ? { from: wk, to: bk } : { from: bk, to: wk };
        const side = holder === 'w' ? 'White' : 'Black';
        ideas.push({ kind: 'opposition', lineId: 'endgame.opposition', slots: { side }, side: holder, guard });
      }
    }
  }

  if (!isEndgameMaterial(chess)) return ideas;

  // passed pawns: push your own with support, blockade theirs
  for (const pawn of passedPawns(chess, player)) {
    const path = pawnPath(pawn, player);
    const move = confirmed((from, to) => from === pawn && path.includes(to));
    if (move) {
      const arrow = { from: pawn, to: path[path.length - 1] };
      ideas.push({ kind: 'passed-pawn', lineId: 'endgame.passed', slots: { file: pawn[0] }, side: player, arrow, move });
    }
  }
  for (const pawn of passedPawns(chess, other)) {
    const path = pawnPath(pawn, other);
    const move = confirmed((_from, to) => path.includes(to));
    if (move) {
      const arrow = { from: pawn, to: path[path.length - 1] };
      ideas.push({ kind: 'passed-pawn', lineId: 'endgame.passed.theirs', slots: { file: pawn[0] }, side: other, arrow, move });
    }
  }

  // a rook can get behind its own passed pawn
  const rooks = chess.findPiece({ type: 'r', color: player });
  for (const pawn of passedPawns(chess, player)) {
    const behind = (sq: Square): boolean =>
      sq[0] === pawn[0] &&
      forward(player) * (rankIndex(pawn) - rankIndex(sq)) > 0 &&
      between(sq, pawn).every((s) => !chess.get(s));
    if (rooks.some(behind)) continue;
    const move = confirmed((from, to) => rooks.includes(from) && behind(to));
    if (move) {
      const arrow = { from: move.slice(0, 2) as Square, to: move.slice(2, 4) as Square };
      ideas.push({ kind: 'rook-behind', lineId: 'endgame.rook-behind', slots: { file: pawn[0] }, side: player, arrow, move });
      break;
    }
  }

  // the king fights: queens off, 13 points or fewer each, and the player's king still on its first two ranks
  const king = kingSquare(chess, player);
  const smallArmies = piecePoints(chess, 'w') <= 13 && piecePoints(chess, 'b') <= 13;
  const atHome = (sq: Square): boolean => (player === 'w' ? rankIndex(sq) <= 1 : rankIndex(sq) >= 6);
  if (king && queenCount(chess) === 0 && smallArmies && atHome(king)) {
    const move = confirmed((from, to) => from === king && centreDistance(to) < centreDistance(king));
    if (move) {
      const arrow = { from: king, to: move.slice(2, 4) as Square };
      ideas.push({ kind: 'king-centre', lineId: 'endgame.king-centre', slots: {}, side: player, arrow, move });
    }
  }
  return ideas;
}
