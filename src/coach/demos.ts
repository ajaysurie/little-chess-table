// The secret-move demos (DESIGN.md 8.3): timed scripts of ghost pieces, brass step numbers, arrows,
// trails and check glows, acted out over the real board while the real pieces dim to 55%. The real
// position never changes. EXPLAIN (7.5) reuses them, with a live example when the board has one.
import type { Chess, Move } from '../chess/rules';
import { fileIndex, flipTurn, kingSquare, opposite, parseUci, playUci, rankIndex, squareAt, tryLoad } from '../chess/rules';
import type { Color, Motif, PieceSymbol, SecretKind, Square } from '../chess/types';
import { PIECE_NAME, PIECE_VALUE } from '../chess/types';
import type { ExplainTopic, LineId, Mark } from './types';

export interface DemoStep {
  /** when this step starts, in ms from the start of the demo */
  atMs: number;
  /** every mark shown during this step: a full picture, not a change. A ghost with `from` glides from there */
  marks: Mark[];
  /** real pieces dimmed to 55% */
  dim: boolean;
  /** real pieces hidden during this step (the passed pawn fades, the front piece steps away) */
  hide?: Square[];
}

export interface DemoScript {
  /** the secret acted out; absent for a piece demo ("how does the knight move") */
  secret?: SecretKind;
  /** the position the demo acts on. A textbook example has a different one from the live board */
  fen: string;
  /** the move acted out; '' for a piece demo */
  uci: string;
  /** 3000 to 5000 ms; the demo ends then (or on a tap) */
  durationMs: number;
  lineId: LineId;
  slots: Record<string, string>;
  steps: DemoStep[];
}

type Body = Pick<DemoScript, 'durationMs' | 'lineId' | 'slots' | 'steps'>;

const ghost = (piece: string, square: Square, from?: Square): Mark =>
  from ? { type: 'ghost', piece, square, from } : { type: 'ghost', piece, square };
const stepNo = (n: number, square: Square): Mark => ({ type: 'step', n, square });
const ring = (type: 'check' | 'target', square: Square): Mark => ({ type, square });
const arrow = (from: Square, to: Square): Mark => ({ type: 'arrow-attack', from, to });

function codeAt(c: Chess, sq: Square): string {
  const p = c.get(sq);
  return p ? `${p.color}${p.type}` : 'wp';
}

const sq = (file: string, rank: number): Square => `${file}${rank}` as Square;

function castling(m: Move): Body {
  const rank = Number(m.from[1]);
  const kingside = m.isKingsideCastle();
  const rookFrom = sq(kingside ? 'h' : 'a', rank);
  const rookTo = sq(kingside ? 'f' : 'd', rank);
  const k = `${m.color}k`;
  const r = `${m.color}r`;
  return {
    durationMs: 4000,
    lineId: 'demo.castling',
    slots: {},
    steps: [
      { atMs: 0, dim: true, marks: [ghost(k, m.from), ghost(r, rookFrom)] },
      // 1: the ghost king slides two squares
      { atMs: 500, dim: true, marks: [ghost(k, m.to, m.from), ghost(r, rookFrom), stepNo(1, m.to)] },
      // 2: the ghost rook jumps to its other side
      { atMs: 1700, dim: true, marks: [ghost(k, m.to), ghost(r, rookTo, rookFrom), stepNo(1, m.to), stepNo(2, rookTo)] },
      { atMs: 3500, dim: false, marks: [] },
    ],
  };
}

function enPassant(m: Move): Body {
  const passed = sq(m.to[0], Number(m.from[1]));
  const start = sq(m.to[0], m.color === 'w' ? 7 : 2);
  const trail: Mark = { type: 'trail', from: start, to: passed };
  return {
    durationMs: 4300,
    lineId: 'demo.enPassant',
    slots: {},
    steps: [
      // 1: the enemy pawn's two-step replays as a dotted trail, and the square it skipped glows brass
      {
        atMs: 0,
        dim: true,
        marks: [ghost(`${opposite(m.color)}p`, passed, start), trail, ring('target', m.to), stepNo(1, start)],
      },
      // 2: the ghost pawn takes onto that square and the passed pawn fades
      {
        atMs: 1800,
        dim: true,
        marks: [trail, ghost(`${m.color}p`, m.to, m.from), stepNo(1, start), stepNo(2, m.to)],
        hide: [passed],
      },
      { atMs: 3800, dim: false, marks: [] },
    ],
  };
}

function promotion(m: Move): Body {
  // a capturing promotion: the taken piece fades as the pawn arrives
  const hide = m.captured ? [m.to] : undefined;
  const step = (atMs: number, marks: Mark[]): DemoStep => (hide ? { atMs, dim: true, marks, hide } : { atMs, dim: true, marks });
  const becomes = (piece: PieceSymbol): Mark[] => [ghost(`${m.color}${piece}`, m.to), stepNo(2, m.to)];
  return {
    durationMs: 4400,
    lineId: 'demo.promotion',
    slots: {},
    steps: [
      // the ghost pawn steps to the last rank and turns into a queen
      step(0, [ghost(`${m.color}p`, m.to, m.from), stepNo(1, m.to)]),
      step(700, becomes('q')),
      // then the other three choices show in turn
      step(1700, becomes('r')),
      step(2400, becomes('b')),
      step(3100, becomes('n')),
      { atMs: 3900, dim: false, marks: [] },
    ],
  };
}

/** Enemy pieces the piece on `from` attacks, the ones a fork is about first (king, bigger, or loose). */
function forkTargets(after: Chess, from: Square, color: Color): Square[] {
  const me = after.get(from);
  if (!me) return [];
  const enemy = opposite(color);
  const attacked: { square: Square; type: PieceSymbol }[] = [];
  for (const row of after.board()) {
    for (const p of row) {
      if (p && p.color === enemy && after.attackers(p.square, color).includes(from)) {
        attacked.push({ square: p.square, type: p.type });
      }
    }
  }
  const worth = attacked.filter(
    (a) => a.type === 'k' || PIECE_VALUE[a.type] > PIECE_VALUE[me.type] || after.attackers(a.square, enemy).length === 0,
  );
  const list = worth.length >= 2 ? worth : attacked;
  list.sort((a, b) => PIECE_VALUE[b.type] - PIECE_VALUE[a.type]);
  return list.slice(0, 3).map((a) => a.square);
}

function fork(m: Move, after: Chess): Body {
  const code = codeAt(after, m.to);
  const targets = forkTargets(after, m.to, m.color);
  const steps: DemoStep[] = [{ atMs: 0, dim: true, marks: [ghost(code, m.to, m.from), stepNo(1, m.to)] }];
  // attack arrows draw to each target one after the other, at most two on the board at once
  let atMs = 900;
  targets.forEach((_target, i) => {
    const shown = targets.slice(Math.max(0, i - 1), i + 1);
    const marks: Mark[] = [ghost(code, m.to), stepNo(1, m.to)];
    for (const s of shown) {
      marks.push(arrow(m.to, s));
      if (after.get(s)?.type === 'k') marks.push(ring('check', s));
    }
    targets.slice(0, i + 1).forEach((s, j) => marks.push(stepNo(j + 2, s)));
    steps.push({ atMs, dim: true, marks });
    atMs += 1000;
  });
  const end = Math.max(2500, atMs - 1000 + 1400);
  steps.push({ atMs: end, dim: false, marks: [] });
  return { durationMs: Math.min(5000, Math.max(3000, end + 500)), lineId: 'demo.fork', slots: {}, steps };
}

interface Pin {
  attacker: Square;
  pinned: Square;
  behind: Square;
}

const DIAGONALS: readonly [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const LINES: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const KNIGHT_JUMPS: readonly [number, number][] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const KING_STEPS: readonly [number, number][] = [...LINES, ...DIAGONALS];

function raysOf(type: PieceSymbol): readonly [number, number][] {
  if (type === 'b') return DIAGONALS;
  if (type === 'r') return LINES;
  if (type === 'q') return KING_STEPS;
  return [];
}

/** A line from the piece on `from` through one enemy piece to the king or a more valuable piece. */
function pinFrom(c: Chess, from: Square, color: Color): Pin | null {
  const p = c.get(from);
  if (!p || p.color !== color) return null;
  for (const [df, dr] of raysOf(p.type)) {
    let front: Square | null = null;
    for (let i = 1; i < 8; i++) {
      const s = squareAt(fileIndex(from) + df * i, rankIndex(from) + dr * i);
      if (!s) break;
      const q = c.get(s);
      if (!q) continue;
      if (q.color === color) break;
      if (!front) {
        if (q.type === 'k') break;
        front = s;
        continue;
      }
      const frontType = c.get(front)?.type ?? 'p';
      if (q.type === 'k' || PIECE_VALUE[q.type] > PIECE_VALUE[frontType]) return { attacker: from, pinned: front, behind: s };
      break;
    }
  }
  return null;
}

function findPin(c: Chess, color: Color, moved: Square): Pin | null {
  const first = pinFrom(c, moved, color);
  if (first) return first;
  for (const row of c.board()) {
    for (const p of row) {
      if (p && p.color === color && 'brq'.includes(p.type)) {
        const pin = pinFrom(c, p.square, color);
        if (pin) return pin;
      }
    }
  }
  return null;
}

/** Where the pinned piece tries to step: a square off the pin line it could reach. */
function tryStep(c: Chess, pin: Pin): Square | null {
  const p = c.get(pin.pinned);
  if (!p) return null;
  const lineDf = Math.sign(fileIndex(pin.behind) - fileIndex(pin.attacker));
  const lineDr = Math.sign(rankIndex(pin.behind) - rankIndex(pin.attacker));
  const steps = p.type === 'n' ? KNIGHT_JUMPS : KING_STEPS;
  for (const [df, dr] of steps) {
    const onLine = (df === lineDf && dr === lineDr) || (df === -lineDf && dr === -lineDr);
    if (onLine) continue;
    const s = squareAt(fileIndex(pin.pinned) + df, rankIndex(pin.pinned) + dr);
    if (!s) continue;
    const there = c.get(s);
    if (there && there.color === p.color) continue;
    return s;
  }
  return null;
}

function pin(m: Move, after: Chess): Body {
  const code = codeAt(after, m.to);
  const opening: DemoStep = { atMs: 0, dim: true, marks: [ghost(code, m.to, m.from), stepNo(1, m.to)] };
  const found = findPin(after, m.color, m.to);
  if (!found) {
    return { durationMs: 3000, lineId: 'demo.pin', slots: { behind: 'king' }, steps: [opening, { atMs: 2500, dim: false, marks: [] }] };
  }
  const base: Mark[] = [ghost(code, m.to), stepNo(1, m.to), arrow(found.attacker, found.behind), stepNo(2, found.pinned)];
  const steps: DemoStep[] = [
    opening,
    // a line runs from the attacker through the pinned piece to the piece behind
    { atMs: 900, dim: true, marks: base },
  ];
  const trySquare = tryStep(after, found);
  if (trySquare) {
    const pinnedCode = codeAt(after, found.pinned);
    // the pinned piece tries a small step and springs back
    steps.push({ atMs: 2000, dim: true, marks: [...base, ghost(pinnedCode, trySquare, found.pinned)], hide: [found.pinned] });
    steps.push({ atMs: 2500, dim: true, marks: [...base, ghost(pinnedCode, found.pinned, trySquare)], hide: [found.pinned] });
  }
  steps.push({ atMs: 3700, dim: false, marks: [] });
  const behind = after.get(found.behind)?.type ?? 'k';
  return { durationMs: 4200, lineId: 'demo.pin', slots: { behind: PIECE_NAME[behind] }, steps };
}

function discoveredCheck(m: Move, after: Chess): Body {
  const code = codeAt(after, m.to);
  const king = kingSquare(after, opposite(m.color));
  const checkers = king ? after.attackers(king, m.color) : [];
  const behind = checkers.find((s) => s !== m.to) ?? checkers[0];
  const steps: DemoStep[] = [
    // the ghost of the front piece steps away
    { atMs: 0, dim: true, marks: [ghost(code, m.to, m.from), stepNo(1, m.to)], hide: [m.from] },
  ];
  if (king && behind) {
    // a line opens from the piece behind to the king, with the check glow
    steps.push({
      atMs: 1100,
      dim: true,
      marks: [ghost(code, m.to), stepNo(1, m.to), arrow(behind, king), ring('check', king), stepNo(2, behind)],
      hide: [m.from],
    });
  }
  steps.push({ atMs: 3300, dim: false, marks: [] });
  return { durationMs: 3800, lineId: 'demo.discoveredCheck', slots: {}, steps };
}

/**
 * The demo for a secret, acted out from `fen` with the move `uci` (the move that is or was the
 * secret). Null when the move is not legal there, or is not that kind of move (castling, en
 * passant and promotion are checked; tactics are drawn from the position's geometry).
 */
export function demoScript(secret: SecretKind, fen: string, uci: string): DemoScript | null {
  const after = tryLoad(fen);
  if (!after) return null;
  let m = playUci(after, uci);
  if (!m && secret === 'promotion' && !parseUci(uci)?.promotion) m = playUci(after, `${uci}q`);
  if (!m) return null;
  const head = { secret, fen, uci: `${m.from}${m.to}${m.promotion ?? ''}` };
  switch (secret) {
    case 'castling':
      return m.isKingsideCastle() || m.isQueensideCastle() ? { ...head, ...castling(m) } : null;
    case 'enPassant':
      return m.isEnPassant() ? { ...head, ...enPassant(m) } : null;
    case 'promotion':
      return m.isPromotion() ? { ...head, ...promotion(m) } : null;
    case 'fork':
      return { ...head, ...fork(m, after) };
    case 'pin':
      return { ...head, ...pin(m, after) };
    case 'discoveredCheck':
      return { ...head, ...discoveredCheck(m, after) };
  }
}

// Textbook examples for EXPLAIN when the live board has none (the positions of DESIGN.md 10.1).
const EXAMPLES: Record<SecretKind, { fen: string; uci: string }> = {
  castling: { fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', uci: 'e1g1' },
  enPassant: { fen: 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3', uci: 'e5d6' },
  promotion: { fen: '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1', uci: 'e7e8q' },
  fork: { fen: 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', uci: 'b5c7' },
  pin: { fen: '4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', uci: 'f1b5' },
  discoveredCheck: { fen: '4k3/8/8/8/4N3/8/8/4RK2 w - - 0 1', uci: 'e4c5' },
};

const swapCase = (s: string): string =>
  s.replace(/[a-zA-Z]/g, (ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()));
const mirrorRank = (square: string): string => `${square[0]}${9 - Number(square[1])}`;

/** The same example with the colours swapped and the board turned, so Black sees it from his side. */
function mirrored(example: { fen: string; uci: string }): { fen: string; uci: string } {
  const [board, side, castle, ep, half, full] = example.fen.split(' ');
  const swapped = swapCase(castle);
  const rights = castle === '-' ? '-' : 'KQkq'.split('').filter((ch) => swapped.includes(ch)).join('');
  const fen = [
    swapCase(board.split('/').reverse().join('/')),
    side === 'w' ? 'b' : 'w',
    rights,
    ep === '-' ? '-' : mirrorRank(ep),
    half,
    full,
  ].join(' ');
  const uci = `${mirrorRank(example.uci.slice(0, 2))}${mirrorRank(example.uci.slice(2, 4))}${example.uci.slice(4)}`;
  return { fen, uci };
}

/** The player's own example on the live board, when there is one. */
function liveExample(secret: SecretKind, fen: string, player: Color, motifs: readonly Motif[]): string | null {
  const c = tryLoad(fen);
  if (!c || c.turn() !== player) return null;
  const moves = c.moves({ verbose: true });
  const uci = (m: Move | undefined): string | null => (m ? `${m.from}${m.to}${m.promotion ?? ''}` : null);
  switch (secret) {
    case 'castling':
      return uci(moves.find((m) => m.isKingsideCastle()) ?? moves.find((m) => m.isQueensideCastle()));
    case 'enPassant':
      return uci(moves.find((m) => m.isEnPassant()));
    case 'promotion':
      return uci(moves.find((m) => m.isPromotion() && m.promotion === 'q'));
    default: {
      const motif = motifs.find((x) => x.kind === secret && x.status === 'available' && x.confirmed && x.by === player);
      return motif?.move.uci ?? null;
    }
  }
}

const CENTRE: readonly Square[] = ['d4', 'e4', 'd5', 'e5', 'c4', 'f4', 'c5', 'f5', 'c3', 'f3', 'c6', 'f6'];

/** "The knight moves like this": a ghost on a clear square and where it can go on an open board. */
function pieceDemo(piece: PieceSymbol, fen: string, player: Color): DemoScript {
  const c = tryLoad(fen);
  const empty = (s: Square): boolean => !c?.get(s);
  const forward = player === 'w' ? 1 : -1;
  let at: Square;
  if (piece === 'p') {
    // A pawn starts from its own first square (on top of his real pawn, or an empty one), so the
    // demo shows the two-step as well as the single step.
    const start = player === 'w' ? 2 : 7;
    const file = ['d', 'e', 'c', 'f', 'b', 'g', 'a', 'h'].find((f) => {
      const there = c?.get(sq(f, start));
      const own = !there || (there.color === player && there.type === 'p');
      return own && empty(sq(f, start + forward)) && empty(sq(f, start + 2 * forward));
    });
    at = file ? sq(file, start) : (CENTRE.find(empty) ?? 'd4');
  } else {
    at = CENTRE.find(empty) ?? 'd4';
  }
  const f0 = fileIndex(at);
  const r0 = rankIndex(at);
  const reach: Mark[] = [];
  if (piece === 'n' || piece === 'k') {
    for (const [df, dr] of piece === 'n' ? KNIGHT_JUMPS : KING_STEPS) {
      const s = squareAt(f0 + df, r0 + dr);
      if (s) reach.push({ type: 'safe', square: s });
    }
  } else if (piece === 'p') {
    const startRank = player === 'w' ? 1 : 6;
    for (let i = 1; i <= (r0 === startRank ? 2 : 1); i++) {
      const s = squareAt(f0, r0 + forward * i);
      if (s) reach.push({ type: 'safe', square: s });
    }
  } else {
    // sliders: a dotted trail to the edge of the board in each direction they move
    for (const [df, dr] of raysOf(piece)) {
      let last: Square | null = null;
      for (let i = 1; i < 8; i++) {
        const s = squareAt(f0 + df * i, r0 + dr * i);
        if (!s) break;
        last = s;
      }
      if (last) reach.push({ type: 'trail', from: at, to: last });
    }
  }
  const code = `${player}${piece}`;
  return {
    fen,
    uci: '',
    durationMs: 3500,
    lineId: 'explain.piece',
    slots: { piece: PIECE_NAME[piece] },
    steps: [
      { atMs: 0, dim: true, marks: [ghost(code, at)] },
      { atMs: 600, dim: true, marks: [ghost(code, at), ...reach] },
      { atMs: 3000, dim: false, marks: [] },
    ],
  };
}

/**
 * The board demo for an EXPLAIN topic (DESIGN.md 7.5): a piece topic shows the piece as a ghost on
 * a clear square with where it can go; castling, en passant, promotion, fork and pin use the 8.3
 * demo on the player's own example when the board has one, else on a textbook position (turned
 * round for Black, so its `fen` differs from the live board). Check, checkmate and stalemate have
 * a line and no demo: null.
 */
export function explainDemo(topic: ExplainTopic, fen: string, player: Color, motifs: readonly Motif[] = []): DemoScript | null {
  if (topic === 'check' || topic === 'checkmate' || topic === 'stalemate') return null;
  if (topic.length === 1) return pieceDemo(topic as PieceSymbol, fen, player);
  const secret = topic as SecretKind;
  const live = liveExample(secret, fen, player, motifs);
  const fromLive = live ? demoScript(secret, fen, live) : null;
  if (fromLive) return fromLive;
  const example = player === 'w' ? EXAMPLES[secret] : mirrored(EXAMPLES[secret]);
  return demoScript(secret, example.fen, example.uci);
}

/**
 * Builds a 1-to-3 move ghost playback right over the live board so a learner can watch
 * "if I go here -> Black responds -> here's what happens next" without changing the real game.
 */
export function sequenceDemo(fen: string, moves: readonly string[], player: Color, maxPlies = 3): DemoScript | null {
  const c = tryLoad(fen);
  if (!c) return null;
  const played: { m: Move; afterCheck: boolean; oppKing: Square | null }[] = [];
  for (const uci of moves.slice(0, maxPlies)) {
    const m = playUci(c, uci);
    if (!m) break;
    const afterCheck = c.inCheck();
    const oppKing = afterCheck ? kingSquare(c, c.turn()) : null;
    played.push({ m, afterCheck, oppKing });
  }
  if (played.length === 0) return null;

  const first = played[0].m;
  const hidden = new Set<Square>();
  const ghosts = new Map<Square, string>();
  const steps: DemoStep[] = [
    {
      atMs: 0,
      dim: true,
      marks: [
        { type: 'focus', square: first.from },
        { type: first.color === player ? 'arrow-idea' : 'arrow-attack', from: first.from, to: first.to },
      ],
    },
  ];

  const STEP_MS = 1250;
  for (let i = 0; i < played.length; i++) {
    const { m, afterCheck, oppKing } = played[i];
    const movingCode = `${m.color}${m.promotion ?? m.piece}`;
    // Hide the original real piece at m.from and any real piece standing on m.to (captured)
    hidden.add(m.from);
    if (m.captured) {
      if (m.isEnPassant()) {
        const epSq = sq(m.to[0], Number(m.from[1]));
        hidden.add(epSq);
        ghosts.delete(epSq);
      } else {
        hidden.add(m.to);
      }
    }
    ghosts.delete(m.from);
    ghosts.delete(m.to);

    // Handle castling rook glide cleanly
    let rookMove: { from: Square; to: Square; code: string } | null = null;
    if (m.isKingsideCastle() || m.isQueensideCastle()) {
      const rank = Number(m.from[1]);
      const rFrom = sq(m.isKingsideCastle() ? 'h' : 'a', rank);
      const rTo = sq(m.isKingsideCastle() ? 'f' : 'd', rank);
      hidden.add(rFrom);
      ghosts.delete(rFrom);
      rookMove = { from: rFrom, to: rTo, code: `${m.color}r` };
    }

    const marks: Mark[] = [];
    // Keep previously moved ghosts in place
    for (const [s, code] of ghosts.entries()) marks.push(ghost(code, s));
    // Glide current moving piece (and castling rook if any)
    marks.push(ghost(movingCode, m.to, m.from));
    if (rookMove) marks.push(ghost(rookMove.code, rookMove.to, rookMove.from));

    // Visual arrow + step badge + tactical ring
    const isAttack = m.color !== player || Boolean(m.captured);
    marks.push({ type: isAttack ? 'arrow-attack' : 'arrow-idea', from: m.from, to: m.to });
    marks.push(stepNo(i + 1, m.to));
    if (afterCheck && oppKing) marks.push(ring('check', oppKing));
    else if (m.captured) marks.push(m.color === player ? ring('target', m.to) : { type: 'danger', square: m.to });

    steps.push({
      atMs: 320 + i * STEP_MS,
      dim: true,
      hide: [...hidden],
      marks,
    });

    ghosts.set(m.to, movingCode);
    if (rookMove) ghosts.set(rookMove.to, rookMove.code);
  }

  const fadeAt = 320 + played.length * STEP_MS + 550;
  steps.push({ atMs: fadeAt, dim: false, marks: [] });

  return {
    fen,
    uci: `${first.from}${first.to}${first.promotion ?? ''}`,
    durationMs: fadeAt + 350,
    lineId: '',
    slots: {},
    steps,
  };
}

/**
 * Shows what the opponent threatens to do if the player does nothing (1 move: opponent captures or mates;
 * optional 2nd move: player's defender recaptures to demonstrate why a piece is guarded).
 */
export function threatDemo(fen: string, opponentUci: string, player: Color, recaptureUci?: string): DemoScript | null {
  const c = tryLoad(fen);
  if (!c) return null;
  const opp = opposite(player);
  const startFen = c.turn() === opp ? fen : flipTurn(fen);
  if (!startFen) return null;
  const moves = recaptureUci ? [opponentUci, recaptureUci] : [opponentUci];
  return sequenceDemo(startFen, moves, player, moves.length);
}
