// Real chess concept classifier for suggested moves ("What do I do now?"),
// unprompted concept stamps, and end-of-game "Your best move" replays.
import type { Chess, Move } from 'chess.js';
import type { ConceptId, Motif, PieceSymbol, PositionFacts, Square, StampKind } from './types';
import { PIECE_NAME, PIECE_VALUE } from './types';
import { captureGain, capturesOnto, guards as guardsOf, threatsIn } from './exchange';
import { openingAfterMove } from './openings';
import { tryMoveFacts } from './purpose';
import { findMove, flipTurn, opposite, parseUci, rankIndex, tryLoad, uciOf } from './rules';
import type { Mark } from '../coach/types';

export interface MoveConcept {
  id: ConceptId;
  /** Short badge shown on Ollie's card: "Develop", "Fork", "Castle", "Chase the queen"... */
  chip: string;
  /** Real chess keyword this concept teaches (required in LLM rewords when present). */
  term: string;
  move: { uci: string; san: string; from: Square; to: Square; piece: PieceSymbol };
  /** 1-2 short kid-friendly sentences using authentic chess terminology. */
  kidLine: string;
  /** Grown-up explanation with notation and optional engine continuation. */
  grownupLine: string;
  /** Marks to show on the board for this move (primary idea arrow + supporting rings/guards). */
  marks: Mark[];
  /** Concept stamp earned when the player finds this concept unprompted. */
  stamp?: StampKind;
  /** Engine principal variation starting with this move (used for "Watch why" playback). */
  pv?: string[];
  /** Higher = more memorable for end-of-game "Your best move" highlight. */
  priority: number;
}

export interface StampInfo {
  kind: StampKind;
  title: string;
  gloss: string;
}

export const STAMP_CATALOG: readonly StampInfo[] = [
  { kind: 'develop', title: 'Develop', gloss: 'Bring knights and bishops off the back row.' },
  { kind: 'center', title: 'Center', gloss: 'Control the middle squares of the board.' },
  { kind: 'castle', title: 'Castle', gloss: 'Tuck your king behind pawns and activate a rook.' },
  { kind: 'defend', title: 'Defend', gloss: 'Protect a piece so it cannot be won for free.' },
  { kind: 'chase-queen', title: 'Chase the queen', gloss: 'Attack an early queen while building your army.' },
  { kind: 'open-diagonal', title: 'Open diagonal', gloss: 'Clear a line so your bishop or queen sees further.' },
  { kind: 'connect-rooks', title: 'Connect rooks', gloss: 'Clear the back row so your rooks protect each other.' },
  { kind: 'win-piece', title: 'Win a piece', gloss: 'Spot and capture an undefended piece.' },
  { kind: 'fork', title: 'Fork', gloss: 'Attack two enemy pieces at the same time.' },
  { kind: 'pin', title: 'Pin', gloss: 'Freeze a piece in front of a more valuable one.' },
  { kind: 'discovered-attack', title: 'Discovered attack', gloss: 'Move one piece to uncover an attack behind it.' },
  { kind: 'promote', title: 'Promote', gloss: 'March a pawn all the way to become a new piece.' },
];

const CENTRE: ReadonlySet<Square> = new Set(['d4', 'e4', 'd5', 'e5']);

function pieceName(p: PieceSymbol): string {
  return PIECE_NAME[p];
}

function cap(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function legalByUci(c: Chess, uci: string): Move | null {
  const p = parseUci(uci);
  return p ? (findMove(c, p.from, p.to, p.promotion) ?? null) : null;
}

function formatShortPv(fen: string, pv: readonly string[] | undefined, max = 3): string {
  if (!pv || pv.length === 0) return '';
  const c = tryLoad(fen);
  if (!c) return '';
  let moveNo = Number(fen.split(' ')[5]) || 1;
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    const side = c.turn();
    const m = legalByUci(c, uci);
    if (!m) break;
    c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    if (side === 'w') out.push(`${moveNo}.${m.san}`);
    else {
      out.push(out.length === 0 ? `${moveNo}...${m.san}` : m.san);
      moveNo++;
    }
  }
  return out.join(' ');
}

/** True when `m` attacks the opponent's queen from its destination square (and the move isn't losing the piece for free). */
function chasesQueen(fenBefore: string, m: Move): Square | null {
  const after = tryLoad(fenBefore);
  if (!after) return null;
  const mover = after.turn();
  const opp = opposite(mover);
  const played = after.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  if (!played || m.piece === 'q' || m.piece === 'k') return null;
  // Don't call it chasing if the moved piece itself can just be captured for free by the queen or anyone else.
  if (threatsIn(after).some((t) => t.victimSquare === m.to && t.gain >= 2)) return null;
  const flipped = flipTurn(after.fen());
  const probe = flipped ? tryLoad(flipped) : null;
  if (!probe) return null;
  const qHit = probe.moves({ verbose: true, square: m.to }).find((capMove) => capMove.captured === 'q' && probe.get(capMove.to)?.color === opp);
  return qHit ? qHit.to : null;
}

/** Checks if `m` rescues a piece that was in danger before `m` (by moving, defending, or capturing the attacker). */
function savedPieceInfo(
  fenBefore: string,
  m: Move,
): { mode: 'move' | 'defend' | 'capture'; victimPiece: PieceSymbol; victimSquare: Square; guardSquare?: Square } | null {
  const before = tryLoad(fenBefore);
  if (!before) return null;
  const mover = before.turn();
  const oppBefore = flipTurn(fenBefore);
  const oppChess = oppBefore ? tryLoad(oppBefore) : null;
  if (!oppChess) return null;
  const dangers = threatsIn(oppChess).filter((t) => t.gain >= 2);
  if (dangers.length === 0) return null;

  const after = tryLoad(fenBefore);
  if (!after) return null;
  after.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  const dangersAfter = threatsIn(after).filter((t) => t.gain >= 2);

  for (const d of dangers) {
    const newSq = d.victimSquare === m.from ? m.to : d.victimSquare;
    const stillInDanger = dangersAfter.some((x) => x.victimSquare === newSq);
    if (stillInDanger) continue;
    if (d.victimSquare === m.from) {
      return { mode: 'move', victimPiece: d.victimPiece, victimSquare: d.victimSquare };
    }
    if (m.isCapture() && d.from === m.to) {
      return { mode: 'capture', victimPiece: d.victimPiece, victimSquare: d.victimSquare };
    }
    const pieceNow = after.get(d.victimSquare);
    if (pieceNow?.color === mover) {
      const guardsNow = guardsOf(after.fen(), d.victimSquare);
      const guardSq = guardsNow.includes(m.to) ? m.to : guardsNow[0];
      return { mode: 'defend', victimPiece: d.victimPiece, victimSquare: d.victimSquare, guardSquare: guardSq };
    }
  }
  return null;
}

export interface ClassifyOptions {
  /** Confirmed motif for this move, if already computed by the engine. */
  motif?: Motif;
  /** Engine PV for grown-up line display. */
  pv?: readonly string[];
  /** True when we know the move is engine-approved (for tactics/stamps). */
  engineConfirmed?: boolean;
}

/**
 * Classifies one legal move into a real chess concept with kid and grown-up explanations and board marks.
 * Returns null only if `fenBefore` or `uci` is invalid.
 */
export function classifyMoveConcept(fenBefore: string, uci: string, opts: ClassifyOptions = {}): MoveConcept | null {
  const chess = tryLoad(fenBefore);
  if (!chess) return null;
  const m = legalByUci(chess, uci);
  if (!m) return null;

  const mover = chess.turn();
  const mf = tryMoveFacts(fenBefore, uci);
  if (!mf) return null;

  const after = tryLoad(fenBefore)!;
  after.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  const inCheckBefore = chess.inCheck();
  const isMate = after.isCheckmate();
  const gain = m.captured ? captureGain(chess, m) : 0;
  const lineSuffix = (() => {
    const pv = formatShortPv(fenBefore, opts.pv);
    return pv ? ` Line: ${pv}.` : '';
  })();

  const baseMove = { uci: uciOf(m), san: m.san, from: m.from, to: m.to, piece: m.piece };
  const arrow: Mark = { type: 'arrow-idea', from: m.from, to: m.to };
  const pName = pieceName(m.piece);

  const pvList = opts.pv && opts.pv.length > 0 ? [...opts.pv] : [baseMove.uci];

  const make = (
    id: ConceptId,
    chip: string,
    term: string,
    kidLine: string,
    grownupCore: string,
    marks: Mark[],
    priority: number,
    stamp?: StampKind,
  ): MoveConcept => ({
    id,
    chip,
    term,
    move: baseMove,
    kidLine,
    grownupLine: `${grownupCore}${lineSuffix}`,
    marks,
    pv: pvList,
    priority,
    ...(stamp ? { stamp } : {}),
  });

  // 1. Checkmate
  if (isMate) {
    return make(
      'checkmate',
      'Checkmate',
      'checkmate',
      `Checkmate! Move your ${pName} here to win the game.`,
      `${m.san} is checkmate.`,
      [arrow],
      100,
    );
  }

  // 2. Escape check
  if (inCheckBefore) {
    const how = m.isCapture()
      ? `Capture with your ${pName} to get out of check.`
      : m.piece === 'k'
        ? 'Move your king to safety to escape check.'
        : `Block the check with your ${pName} to protect your king.`;
    return make('escape-check', 'Escape check', 'check', how, `${m.san} answers the check.`, [arrow], 92);
  }

  // 3. Confirmed or clear tactical motifs (fork, pin, skewer, discovered attack)
  const motif = opts.motif;
  const motifKind = motif?.kind;
  const hasFork = motifKind === 'fork' || (opts.engineConfirmed !== false && mf.purposes.includes('fork'));
  if (hasFork) {
    const targets = motif?.targets ?? mf.details.find((d) => d.purpose === 'fork')?.targets ?? [];
    const targetMarks: Mark[] = targets.slice(0, 2).map((sq) => ({ type: 'target', square: sq }));
    const tNames = targets
      .slice(0, 2)
      .map((sq) => after.get(sq)?.type)
      .filter((t): t is PieceSymbol => !!t)
      .map(pieceName);
    const kid =
      tNames.length === 2
        ? `Fork! Your ${pName} attacks their ${tNames[0]} and ${tNames[1]} at once.`
        : `Fork! Your ${pName} attacks two pieces at the same time.`;
    return make('fork', 'Fork', 'fork', kid, `${m.san} is a fork with the ${pName}.`, [arrow, ...targetMarks], 95, 'fork');
  }

  const hasPin = motifKind === 'pin' || motifKind === 'pinToPiece' || (opts.engineConfirmed !== false && mf.purposes.includes('pin'));
  if (hasPin) {
    const d = mf.details.find((x) => x.purpose === 'pin');
    const pinnedSq = motif?.pinned ?? d?.pinnedSquare;
    const pinnedPiece = pinnedSq ? after.get(pinnedSq)?.type : d?.victimPiece;
    const behindPiece = motif?.behind ? after.get(motif.behind)?.type : d?.behindPiece;
    if (pinnedPiece && PIECE_VALUE[pinnedPiece] >= 3) {
      const extra: Mark[] = pinnedSq ? [{ type: 'target', square: pinnedSq }] : [];
      const kid = behindPiece
        ? `Pin! Your ${pName} traps their ${pieceName(pinnedPiece)} in front of their ${pieceName(behindPiece)}.`
        : `Pin! Your ${pName} freezes their piece in place.`;
      return make('pin', 'Pin', 'pin', kid, `${m.san} pins the ${pieceName(pinnedPiece)}.`, [arrow, ...extra], 90, 'pin');
    }
  }

  const hasSkewer = motifKind === 'skewer' || (opts.engineConfirmed !== false && mf.purposes.includes('skewer'));
  if (hasSkewer) {
    const d = mf.details.find((x) => x.purpose === 'skewer');
    const frontPiece = d?.victimPiece ? pieceName(d.victimPiece) : 'piece';
    const behindPiece = d?.behindPiece ? pieceName(d.behindPiece) : 'piece behind it';
    return make(
      'skewer',
      'Skewer',
      'skewer',
      `Skewer! Attack their ${frontPiece} to win the ${behindPiece} behind it.`,
      `${m.san} skewers the ${frontPiece} and ${behindPiece}.`,
      [arrow],
      88,
      'pin',
    );
  }

  const hasDiscovered =
    motifKind === 'discoveredCheck' ||
    motifKind === 'doubleCheck' ||
    motifKind === 'discoveredAttack' ||
    (opts.engineConfirmed !== false && mf.purposes.includes('discovered-attack'));
  if (hasDiscovered) {
    const d = mf.details.find((x) => x.purpose === 'discovered-attack');
    const behind = d?.behindPiece ? pieceName(d.behindPiece) : 'piece';
    const kid = mf.gaveCheck
      ? `Discovered check! Moving your ${pName} lets your ${behind} give check.`
      : `Discovered attack! Moving your ${pName} opens an attack for your ${behind}.`;
    return make(
      'discovered-attack',
      mf.gaveCheck ? 'Discovered check' : 'Discovered attack',
      'discovered',
      kid,
      `${m.san} creates a discovered ${mf.gaveCheck ? 'check' : 'attack'}.`,
      [arrow],
      91,
      'discovered-attack',
    );
  }

  // 4. Promotion
  if (m.promotion) {
    const promo = pieceName(m.promotion);
    return make(
      'promote',
      'Promote',
      'promote',
      `Promote your pawn! Turn it into a brand-new ${promo}.`,
      `${m.san} promotes the pawn to a ${promo}.`,
      [arrow],
      89,
      'promote',
    );
  }

  // 5. Win a free piece (or winning capture)
  if (m.captured && (gain >= 2 || (gain >= 1 && capturesOnto(after, m.to).length === 0))) {
    const victim = pieceName(m.captured);
    const free = capturesOnto(after, m.to).length === 0;
    const kid = free
      ? `Win a free ${victim}! Capture it with your ${pName}.`
      : `Win material! Your ${pName} wins their ${victim}.`;
    return make(
      'win-piece',
      `Win the ${victim}`,
      'capture',
      kid,
      `${m.san} wins the ${victim}.`,
      [arrow, { type: 'target', square: m.to }],
      84,
      'win-piece',
    );
  }

  // 6. Save or defend a piece in danger
  const saved = savedPieceInfo(fenBefore, m);
  if (saved) {
    const vName = pieceName(saved.victimPiece);
    if (saved.mode === 'capture') {
      return make(
        'save-piece',
        'Capture attacker',
        'defend',
        `Defend your ${vName} by capturing the piece attacking it.`,
        `${m.san} removes the attacker threatening your ${vName}.`,
        [arrow, { type: 'target', square: m.to }],
        82,
        'defend',
      );
    }
    if (saved.mode === 'defend') {
      const guardMarks: Mark[] = saved.guardSquare ? [arrow, { type: 'guard', from: saved.guardSquare, to: saved.victimSquare }] : [arrow];
      return make(
        'defend',
        'Defend',
        'defend',
        `Defend your ${vName} with your ${pName}. Now it is protected.`,
        `${m.san} defends the ${vName}.`,
        guardMarks,
        80,
        'defend',
      );
    }
    return make(
      'save-piece',
      'Save your piece',
      'safe',
      `Save your ${vName}! Move it to a safe square.`,
      `${m.san} moves the attacked ${vName} to safety.`,
      [arrow],
      78,
    );
  }

  // 7. Castling
  if (m.isKingsideCastle() || m.isQueensideCastle()) {
    return make(
      'castle',
      'Castle',
      'castle',
      'Castle! Tuck your king behind pawns and bring out your rook.',
      `${m.san} castles: your king gets safe and the rook enters play.`,
      [arrow],
      76,
      'castle',
    );
  }

  // 8. Chase the queen (especially developing while chasing an early queen!)
  const chasedQueenSq = chasesQueen(fenBefore, m);
  if (chasedQueenSq) {
    const developing = (m.piece === 'n' || m.piece === 'b') && rankIndex(m.from) === (mover === 'w' ? 0 : 7);
    const kid = developing
      ? `Chase the queen! Develop your ${pName} and attack their queen.`
      : `Chase the queen! Attack their queen with your ${pName}.`;
    return make(
      'chase-queen',
      'Chase the queen',
      'queen',
      kid,
      `${m.san} chases the queen${developing ? ' while developing' : ''}.`,
      [arrow, { type: 'target', square: chasedQueenSq }],
      79,
      'chase-queen',
    );
  }

  // 8b. Named chess opening (first 10 moves, e.g. Italian Game, Ruy Lopez, Queen's Gambit, King's Pawn Opening)
  const opening = openingAfterMove(fenBefore, uci);
  if (opening) {
    const stamp: StampKind | undefined = mf.purposes.includes('developed')
      ? 'develop'
      : mf.purposes.includes('took-centre') || (m.piece === 'p' && CENTRE.has(m.to))
        ? 'center'
        : undefined;
    const grownupCore = opening.grownupIdea
      ? `${m.san} plays the ${opening.name} (${opening.eco}). ${opening.grownupIdea}`
      : `${m.san} plays the ${opening.name} (${opening.eco}).`;
    return make('develop', opening.family, opening.family.toLowerCase(), opening.kidLine, grownupCore, [arrow], 74, stamp);
  }

  // 9. Develop a minor piece
  if (mf.purposes.includes('developed')) {
    const preparesCastle = mf.purposes.includes('prepares-castling');
    const kid = preparesCastle
      ? `Develop your ${pName} and clear the way to castle.`
      : `Develop your ${pName}! Bring it off the back row to help.`;
    return make(
      'develop',
      'Develop',
      'develop',
      kid,
      `${m.san} develops the ${pName}${preparesCastle ? ' and prepares castling' : ''}.`,
      [arrow],
      70,
      'develop',
    );
  }

  // 10. Control the center with a pawn
  if (mf.purposes.includes('took-centre') || (m.piece === 'p' && CENTRE.has(m.to))) {
    return make(
      'center',
      'Center',
      'center',
      'Control the center! This pawn claims space in the middle.',
      `${m.san} claims central space.`,
      [arrow],
      68,
      'center',
    );
  }

  // 11. Connect the rooks
  if (mf.purposes.includes('connects-rooks')) {
    return make(
      'connect-rooks',
      'Connect rooks',
      'rooks',
      `Connect your rooks! Moving your ${pName} lets your rooks guard each other.`,
      `${m.san} connects your rooks on the back rank.`,
      [arrow],
      66,
      'connect-rooks',
    );
  }

  // 12. Open a diagonal or line for a bishop/rook/queen
  if (mf.purposes.includes('opened-line')) {
    const d = mf.details.find((x) => x.purpose === 'opened-line');
    const behind = d?.behindPiece ? pieceName(d.behindPiece) : 'bishop';
    const isDiag = d?.behindPiece === 'b';
    const chip = isDiag ? 'Open diagonal' : 'Open a line';
    const term = isDiag ? 'diagonal' : 'line';
    const kid = isDiag
      ? `Open the diagonal! Now your ${behind} can see across the board.`
      : `Open a line! Moving your ${pName} activates your ${behind}.`;
    return make(
      'open-diagonal',
      chip,
      term,
      kid,
      `${m.san} opens the ${isDiag ? 'diagonal' : 'line'} for your ${behind}.`,
      [arrow],
      64,
      'open-diagonal',
    );
  }

  // 13. Rook to open or half-open file
  if (mf.purposes.includes('rook-to-open-file')) {
    return make(
      'open-file',
      'Open file',
      'file',
      'Bring your rook to an open file so it controls the lane.',
      `${m.san} puts the rook on an open file.`,
      [arrow],
      62,
    );
  }

  // 14. Attack a piece (creates a real new threat)
  if (mf.purposes.includes('attacks-free-piece') || mf.purposes.includes('attacks-piece')) {
    const d = mf.details.find((x) => x.purpose === 'attacks-free-piece' || x.purpose === 'attacks-piece');
    const victim = d?.victimPiece ? pieceName(d.victimPiece) : 'piece';
    const extra: Mark[] = d?.victimSquare ? [{ type: 'target', square: d.victimSquare }] : [];
    return make(
      'activate',
      `Attack the ${victim}`,
      'attack',
      `Attack their ${victim}! Put pressure on it with your ${pName}.`,
      `${m.san} attacks the ${victim}.`,
      [arrow, ...extra],
      60,
    );
  }

  // 15. Fair trade
  if (m.captured && gain === 0) {
    const victim = pieceName(m.captured);
    return make(
      'trade',
      'Trade',
      'trade',
      `Trade your ${pName} for their ${victim} to simplify the board.`,
      `${m.san} trades ${pName} for ${victim}.`,
      [arrow],
      55,
    );
  }

  // 16. Check
  if (mf.gaveCheck) {
    return make(
      'check',
      'Check',
      'check',
      `Give check with your ${pName}! Their king must respond.`,
      `${m.san} gives check.`,
      [arrow],
      58,
    );
  }

  // 17. Controls center
  if (mf.purposes.includes('controls-centre')) {
    const kid =
      m.piece === 'p'
        ? 'Support the center! This pawn backs up your center squares.'
        : `Centralize your ${pName}! From here it controls the center squares.`;
    return make(
      'center',
      m.piece === 'p' ? 'Support center' : 'Control center',
      'center',
      kid,
      `${m.san} ${m.piece === 'p' ? 'supports the center' : `centralizes the ${pName}`}.`,
      [arrow],
      52,
    );
  }

  // 18. Activate piece (always specific to what the piece actually gains: activity / advancing a pawn / king safety)
  if (m.piece === 'p') {
    return make(
      'activate',
      'Advance pawn',
      'pawn',
      'Push this pawn forward to gain space and open paths.',
      `${m.san} advances the pawn for space.`,
      [arrow],
      45,
    );
  }
  return make(
    'activate',
    `Activate ${pName}`,
    'active',
    `Activate your ${pName}! Move it where it controls more squares.`,
    `${m.san} activates the ${pName}.`,
    [arrow],
    45,
  );
}

/** Rule-based top move fallback when Stockfish hasn't finished yet. */
function ruleBestMoves(c: Chess): Move[] {
  const side = c.turn();
  const scored: { m: Move; score: number }[] = [];
  for (const m of c.moves({ verbose: true })) {
    let score = (m.captured ? PIECE_VALUE[m.captured] : 0) + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0);
    c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    if (c.isCheckmate()) score += 1000;
    else {
      score -= threatsIn(c)[0]?.gain ?? 0;
      if (c.moves({ verbose: true }).some((r) => r.san.endsWith('#'))) score -= 500;
    }
    c.undo();
    if (m.isKingsideCastle() || m.isQueensideCastle()) score += 0.35;
    else if ((m.piece === 'n' || m.piece === 'b') && rankIndex(m.from) === (side === 'w' ? 0 : 7)) score += 0.25;
    else if (m.piece === 'p' && CENTRE.has(m.to)) score += 0.15;
    scored.push({ m, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3).map((x) => x.m);
}

/**
 * Picks up to 2 genuinely distinct suggested moves for "What do I do now?",
 * grounded on Stockfish's top lines (or rules fallback if the engine isn't ready).
 */
export function suggestIdeas(facts: PositionFacts, mode: 'kid' | 'grownup'): MoveConcept[] {
  const c = tryLoad(facts.fen);
  if (!c || c.turn() !== facts.player || c.moves().length === 0) return [];

  const margin = mode === 'kid' ? 65 : 35;
  const candidates: { uci: string; pv?: readonly string[]; engineConfirmed: boolean }[] = [];

  if (facts.best) {
    candidates.push({ uci: facts.best.uci, pv: facts.best.pv, engineConfirmed: true });
    for (const alt of facts.alternatives) {
      if (facts.best.scoreCp - alt.scoreCp <= margin && !candidates.some((x) => x.uci === alt.uci)) {
        candidates.push({ uci: alt.uci, engineConfirmed: true });
      }
    }
  } else {
    for (const m of ruleBestMoves(c)) {
      candidates.push({ uci: uciOf(m), engineConfirmed: false });
    }
  }

  const concepts: MoveConcept[] = [];
  for (const cand of candidates) {
    const motif = facts.motifs.find((mt) => mt.status === 'available' && mt.confirmed && mt.by === facts.player && mt.move.uci === cand.uci);
    const concept = classifyMoveConcept(facts.fen, cand.uci, { motif, pv: cand.pv, engineConfirmed: cand.engineConfirmed });
    if (concept) concepts.push(concept);
  }

  if (concepts.length <= 1) return concepts;

  // In Kid Mode, among equally strong engine moves (within 65 cp), prefer higher-teaching-value
  // concepts like castling, developing, or chasing the queen over subtle quiet pawn pushes.
  if (mode === 'kid') {
    concepts.sort((a, b) => b.priority - a.priority);
  }

  // Pick a second idea that feels genuinely different (different piece or different concept).
  const first = concepts[0];
  const distinct =
    concepts.slice(1).find((x) => x.move.from !== first.move.from && x.id !== first.id) ??
    concepts.slice(1).find((x) => x.move.from !== first.move.from) ??
    concepts[1];
  return distinct ? [first, distinct] : [first];
}

/** Human-readable side label ("White" / "Black"). */
export function sideLabel(color: 'w' | 'b'): string {
  return color === 'w' ? 'White' : 'Black';
}

export function stampInfoFor(kind: StampKind): StampInfo {
  return STAMP_CATALOG.find((s) => s.kind === kind) ?? { kind, title: cap(kind), gloss: '' };
}
