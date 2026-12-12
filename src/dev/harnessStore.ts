// A playable harness for the board (dev only). Both sides are played by hand with real legal moves
// from src/chess/rules.ts; this folder is the one place in the UI allowed to call chess.js.
import { create } from 'zustand';
import type { SoundName } from '../audio/types';
import type { DemoScript, LegalTarget, PromotionPiece } from '../board/types';
import { START_FEN, findMove, isPromotion, kingSquare, tryLoad } from '../chess/rules';
import type { Color, PieceSymbol, Square } from '../chess/types';
import type { Mark } from '../coach/types';

/** dev builds log every sound; production stays silent */
export function logSound(name: SoundName, piece?: PieceSymbol): void {
  if (import.meta.env.DEV) console.debug(`[sound] ${name}${piece ? ` (${piece})` : ''}`);
}

interface Step {
  fen: string;
  lastMove: { from: Square; to: Square } | null;
}

export interface HarnessState {
  fen: string;
  history: Step[];
  lastMove: { from: Square; to: Square } | null;
  orientation: Color;
  selected: Square | null;
  promotion: { from: Square; to: Square } | null;
  check: Square | null;
  tipped: Square | null;
  wobble: { square: Square; key: number } | null;
  sparkle: { key: number; squares: Square[] } | null;
  demo: DemoScript | null;
  marks: Mark[];
  status: string;

  select(square: Square | null): void;
  move(from: Square, to: Square): void;
  promote(piece: PromotionPiece | null): void;
  takeBack(): void;
  newGame(): void;
  loadFen(fen: string, marks?: Mark[]): void;
  flip(): void;
  legalTargets(from: Square): LegalTarget[];
  wobbleAt(square: Square): void;
  tip(square: Square | null): void;
  sparkleAt(squares: Square[]): void;
  startDemo(demo: DemoScript): void;
  endDemo(): void;
  setMarks(marks: Mark[]): void;
}

const targetsCache = new Map<string, Map<Square, LegalTarget[]>>();

function targetsFor(fen: string): Map<Square, LegalTarget[]> {
  let map = targetsCache.get(fen);
  if (map) return map;
  map = new Map();
  const chess = tryLoad(fen);
  if (chess) {
    for (const m of chess.moves({ verbose: true })) {
      const list = map.get(m.from) ?? [];
      // the four promotion choices share one target square
      if (!list.some((t) => t.to === m.to)) list.push({ to: m.to, capture: m.isCapture() });
      map.set(m.from, list);
    }
  }
  if (targetsCache.size > 64) targetsCache.clear();
  targetsCache.set(fen, map);
  return map;
}

/** check, checkmate and status words for a position */
function describe(fen: string): { check: Square | null; mated: Square | null; status: string } {
  const chess = tryLoad(fen);
  if (!chess) return { check: null, mated: null, status: 'bad position' };
  const side = chess.turn();
  const king = kingSquare(chess, side);
  const name = side === 'w' ? 'white' : 'black';
  if (chess.isCheckmate()) return { check: king, mated: king, status: `checkmate: ${name} is mated` };
  if (chess.isStalemate()) return { check: null, mated: null, status: 'stalemate' };
  if (chess.isDraw()) return { check: null, mated: null, status: 'draw' };
  return { check: chess.inCheck() ? king : null, mated: null, status: `${name} to move${chess.inCheck() ? ', in check' : ''}` };
}

const initialSide: Color = typeof location !== 'undefined' && new URLSearchParams(location.search).get('side') === 'b' ? 'b' : 'w';

let serial = 1;

export const useHarness = create<HarnessState>()((set, get) => {
  const place = (fen: string, lastMove: Step['lastMove'], pushFrom?: Step) => {
    const d = describe(fen);
    const before = get();
    set({
      fen,
      lastMove,
      history: pushFrom ? [...before.history, pushFrom] : before.history,
      selected: null,
      promotion: null,
      check: d.check,
      tipped: null,
      wobble: null,
      marks: [],
      status: d.status,
    });
    if (d.mated) {
      // the mated king tips over and a little brass sparkle marks the mating square
      setTimeout(() => {
        if (get().fen !== fen) return;
        set({ tipped: d.mated, sparkle: lastMove ? { key: serial++, squares: [lastMove.to] } : null });
        logSound('tip');
        logSound('win');
      }, 360);
    } else if (d.check) {
      logSound('knock');
    }
  };

  return {
    fen: START_FEN,
    history: [],
    lastMove: null,
    orientation: initialSide,
    selected: null,
    promotion: null,
    check: null,
    tipped: null,
    wobble: null,
    sparkle: null,
    demo: null,
    marks: [],
    status: 'white to move',

    select(square) {
      if (get().selected !== square) set({ selected: square, marks: [] });
    },

    move(from, to) {
      const { fen } = get();
      const chess = tryLoad(fen);
      if (!chess) return;
      if (isPromotion(chess, from, to)) {
        set({ promotion: { from, to }, selected: null });
        return;
      }
      const m = findMove(chess, from, to);
      if (!m) return;
      chess.move({ from: m.from, to: m.to });
      place(chess.fen(), { from, to }, { fen, lastMove: get().lastMove });
    },

    promote(piece) {
      const { fen, promotion } = get();
      if (!promotion) return;
      if (!piece) {
        set({ promotion: null });
        return;
      }
      const chess = tryLoad(fen);
      const m = chess && findMove(chess, promotion.from, promotion.to, piece);
      if (!chess || !m) {
        set({ promotion: null });
        return;
      }
      chess.move({ from: m.from, to: m.to, promotion: piece });
      place(chess.fen(), { from: promotion.from, to: promotion.to }, { fen, lastMove: get().lastMove });
      set({ sparkle: { key: serial++, squares: [promotion.to] } });
      logSound('chime');
    },

    takeBack() {
      const { history } = get();
      const prev = history[history.length - 1];
      if (!prev) return;
      set({ history: history.slice(0, -1) });
      place(prev.fen, prev.lastMove);
    },

    newGame() {
      set({ history: [] });
      place(START_FEN, null);
      logSound('reset');
    },

    loadFen(fen, marks = []) {
      if (!tryLoad(fen)) return;
      set({ history: [] });
      place(fen, null);
      set({ marks });
    },

    flip() {
      set({ orientation: get().orientation === 'w' ? 'b' : 'w', selected: null });
    },

    legalTargets(from) {
      return targetsFor(get().fen).get(from) ?? [];
    },

    wobbleAt(square) {
      set({ wobble: { square, key: serial++ } });
      logSound('rock');
    },

    tip(square) {
      set({ tipped: square });
      if (square) logSound('tip');
    },

    sparkleAt(squares) {
      set({ sparkle: { key: serial++, squares } });
      logSound('chime');
    },

    startDemo(demo) {
      set({ demo, selected: null });
    },

    endDemo() {
      set({ demo: null });
    },

    setMarks(marks) {
      set({ marks, selected: null });
    },
  };
});

declare global {
  interface Window {
    /** dev builds only: the harness store, for scripts/dev-shots.ts */
    __harness?: typeof useHarness;
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') window.__harness = useHarness;
