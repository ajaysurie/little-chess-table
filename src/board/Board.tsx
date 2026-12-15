// The board (DESIGN.md 3.3 to 3.7, 4): walnut frame, inlaid field, 64 veneer squares, coordinates,
// pieces with their board shadows, coach marks, promotion picker, demos and the quiet effects.
// Presentational: the position, the legal moves and every decision come in through props.
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Color, PieceSymbol, Square } from '../chess/types';
import type { Mark } from '../coach/types';
import { DemoLayer, Ghosts } from './DemoLayer';
import { CaptureRipple, DustMotes, Sparkle } from './Effects';
import { ALL_SQUARES, fileOf, isLightSquare, rankOf, squareOrigin } from './geometry';
import { MarkDefsSvg, MarksOver, MarksUnder, limitMarks, markDefIds } from './Marks';
import { initMotionPrefs } from './motion';
import { PieceMotion } from './pieceMotion';
import type { MotionEvents } from './pieceMotion';
import { PieceShadows, PiecesLayer, usePieceTracking } from './Pieces';
import type { ShadowFilters } from './Pieces';
import { placementFromFen } from './pieceTracker';
import { PromotionPicker } from './PromotionPicker';
import type { BoardSound, DemoScript, DemoStep, LegalTarget, PieceCode, PromotionPiece } from './types';
import { usePointerMoves } from './usePointerMoves';

export interface BoardProps {
  /** the position to show: a FEN, or just its board field */
  fen: string;
  /** the player's colour, at the bottom */
  orientation: Color;
  /** one square, from the layout */
  S: number;
  /** frame width, from the layout */
  frame: number;
  /** the frame's top-left corner in the parent */
  x: number;
  y: number;
  /** false during the opponent's turn, a demo, a nudge... (the picker and a demo also block input) */
  interactive: boolean;
  /** the piece in hand (tap selected); controlled by the parent through onSelect */
  selected: Square | null;
  /** legal moves of the piece on `from` */
  legalTargets(from: Square): readonly LegalTarget[];
  onSelect(square: Square | null): void;
  /** the player placed a move (tap or drag). A promotion move should open the picker via `promotion` */
  onMove(from: Square, to: Square): void;
  onSound?(name: BoardSound, piece?: PieceSymbol): void;
  /** whose pieces may be picked up; default: the side to move in `fen` */
  isOwnPiece?(square: Square): boolean;
  lastMove?: { from: Square; to: Square } | null;
  /** the king in check gets the terracotta glow */
  check?: Square | null;
  /** coach marks (3.6); limits are applied here */
  marks?: readonly Mark[];
  /** coordinates on the frame (on by default) */
  coordinates?: boolean;
  /** a pawn waiting for the picker: it is shown on `to` until a choice arrives */
  promotion?: { from: Square; to: Square } | null;
  /** the chosen piece, or null for a tap elsewhere (the pawn goes back) */
  onPromote?(piece: PromotionPiece | null): void;
  /** a ghost demo over the board */
  demo?: DemoScript | null;
  onDemoEnd?(): void;
  /** the piece on `square` wobbles (class `wobble`); a new key plays it again */
  wobble?: { square: Square; key: number } | null;
  /** the mated king tips over (class `tipped`) */
  tipped?: Square | null;
  /** a brass sparkle on these squares, once per key */
  sparkle?: { key: number; squares: readonly Square[] } | null;
  /** a captured piece finished fading off the board: the captured column can slide it in now */
  onCaptureFaded?(piece: PieceCode, square: Square): void;
}

const FILE_LETTERS = 'abcdefgh';
/** the base line of a raised piece, as a fraction of S from the top of its square */
const BASE = 0.87;
const NO_MARKS: readonly Mark[] = [];

/** a whisper of variation per square so the 64 pieces of veneer never read as a flat checker */
function veneerTint(sq: Square, light: boolean): string {
  const f = fileOf(sq);
  const r = rankOf(sq);
  const h = Math.sin(f * 12.9898 + r * 78.233) * 43758.5453;
  const v = (h - Math.floor(h)) * 2 - 1;
  const w = Math.sin(f * 39.3468 + r * 11.135) * 24634.6345;
  const u = (w - Math.floor(w)) * 2 - 1;
  const c = light
    ? [246 + 3 * v, 226 + 4 * v + u, 186 + 5 * v + 2 * u]
    : [185 + 6 * v, 134 + 5 * v + u, 86 + 4 * v + 2 * u];
  return `rgb(${c.map((n) => Math.round(Math.max(0, Math.min(255, n)))).join(',')})`;
}

const Squares = memo(function Squares({ S, orientation }: { S: number; orientation: Color }) {
  return (
    <div className="squares">
      {ALL_SQUARES.map((sq) => {
        const o = squareOrigin(sq, S, orientation);
        const f = fileOf(sq);
        const r = rankOf(sq);
        const light = isLightSquare(sq);
        return (
          <div
            key={sq}
            data-testid={`sq-${sq}`}
            className={light ? 'sq light' : 'sq dark'}
            style={{
              left: o.x,
              top: o.y,
              width: S,
              height: S,
              backgroundColor: veneerTint(sq, light),
              // each square shows its own patch of grain (3.3)
              backgroundPosition: `${-((f * 137 + r * 71) % 400)}px ${-((f * 53 + r * 199) % 400)}px`,
            }}
          />
        );
      })}
      <div className="field-sheen" />
    </div>
  );
});

const Coordinates = memo(function Coordinates({ S, frame, orientation }: { S: number; frame: number; orientation: Color }) {
  // Fraunces 600, 12 (3.2); smaller only on the narrow phone frame
  const size = Math.min(12, Math.max(8, Math.round(frame * 0.6)));
  const files = orientation === 'w' ? FILE_LETTERS : [...FILE_LETTERS].reverse().join('');
  return (
    <div className="coords" aria-hidden="true" style={{ fontSize: size }}>
      {[...files].map((letter, col) => (
        <span key={`f${letter}`} className="coord coord-file" style={{ left: frame + col * S + S / 2, top: frame + 8 * S + frame / 2 }}>
          {letter}
        </span>
      ))}
      {Array.from({ length: 8 }, (_, row) => {
        const rank = orientation === 'w' ? 8 - row : row + 1;
        return (
          <span key={`r${rank}`} className="coord coord-rank" style={{ left: frame / 2, top: frame + row * S + S / 2 }}>
            {rank}
          </span>
        );
      })}
    </div>
  );
});

/** walnut grain in four mitred rails, the grain running along each rail, with hairline joints */
const BoardWood = memo(function BoardWood({ B, frame: F }: { B: number; frame: number }) {
  const top = `M0 0 H${B} L${B - F} ${F} H${F} Z`;
  const bottom = `M0 ${B} L${F} ${B - F} H${B - F} L${B} ${B} Z`;
  const left = `M0 0 L${F} ${F} V${B - F} L0 ${B} Z`;
  const right = `M${B} 0 V${B} L${B - F} ${B - F} V${F} Z`;
  return (
    <div className="board-wood" aria-hidden="true">
      <div className="rails-h" style={{ clipPath: `path('${top} ${bottom}')` }} />
      <div className="rails-v" style={{ clipPath: `path('${left} ${right}')` }}>
        <div className="rails-v-grain" />
      </div>
      <svg className="rail-seams" width={B} height={B} viewBox={`0 0 ${B} ${B}`}>
        <path
          d={`M1 1 L${F} ${F} M${B - 1} 1 L${B - F} ${F} M1 ${B - 1} L${F} ${B - F} M${B - 1} ${B - 1} L${B - F} ${B - F}`}
          stroke="rgba(22, 11, 4, 0.3)"
          strokeWidth="0.8"
          fill="none"
        />
      </svg>
    </div>
  );
});

function ShadowFilterDefs({ ids }: { ids: ShadowFilters }) {
  return (
    <svg className="mark-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id={ids.tight} x="-20%" y="-60%" width="140%" height="220%">
          <feGaussianBlur stdDeviation="0.7" />
        </filter>
        <filter id={ids.soft} x="-25%" y="-80%" width="150%" height="260%">
          <feGaussianBlur stdDeviation="1.25" />
        </filter>
        <filter id={ids.wide} x="-40%" y="-120%" width="180%" height="340%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
      </defs>
    </svg>
  );
}

interface Dust {
  id: number;
  square: Square;
}

interface ActiveSparkle {
  key: number;
  squares: readonly Square[];
}

export function Board(props: BoardProps) {
  initMotionPrefs();
  const { fen, orientation, S, frame, x, y, selected, promotion, demo, marks, wobble, tipped, sparkle } = props;
  const B = 8 * S + 2 * frame;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = useMemo(() => markDefIds(`b${uid}`), [uid]);
  const filters = useMemo<ShadowFilters>(() => ({ tight: `b${uid}-ps-t`, soft: `b${uid}-ps-s`, wide: `b${uid}-ps-w` }), [uid]);
  const boardRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);

  // the latest callbacks, for the motion's events
  const latest = useRef(props);
  latest.current = props;

  const base = useMemo(() => placementFromFen(fen), [fen]);
  const sideToMove: Color = fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
  // a pawn waiting for the picker stands on the promotion square
  const placement = useMemo(() => {
    if (!promotion) return base;
    const code = base.get(promotion.from);
    if (!code) return base;
    const p = new Map(base);
    p.delete(promotion.from);
    p.set(promotion.to, code);
    return p;
  }, [base, promotion]);

  const [dust, setDust] = useState<Dust[]>([]);
  const dustId = useRef(0);
  const gone = useRef<(id: string) => void>(() => {});
  const events = useMemo<MotionEvents>(
    () => ({
      sound: (name, piece) => latest.current.onSound?.(name, piece),
      dust: (square) => {
        const id = ++dustId.current;
        setDust((d) => [...d, { id, square }]);
        setTimeout(() => setDust((d) => d.filter((e) => e.id !== id)), 700);
      },
      gone: (id, code, square, captured) => {
        gone.current(id);
        if (captured) latest.current.onCaptureFaded?.(code, square);
      },
    }),
    [],
  );
  const [motion] = useState(() => new PieceMotion(events, S, orientation));
  useLayoutEffect(() => motion.setGeometry(S, orientation), [motion, S, orientation]);

  // a pawn put back from the promotion picker goes home like any piece set down: the home spring and the tok
  const lastPromotion = useRef(promotion);
  useLayoutEffect(() => {
    const was = lastPromotion.current;
    lastPromotion.current = promotion;
    if (was && !promotion && base.get(was.from)) motion.expectReturn(was.to);
  }, [promotion, base, motion]);

  const tracking = usePieceTracking(placement, motion);
  gone.current = tracking.markGone;

  useLayoutEffect(() => motion.setSelected(selected), [motion, selected, tracking.pieces]);

  // demo timeline
  const [demoStep, setDemoStep] = useState<DemoStep | null>(null);
  const endDemo = useCallback(() => {
    setDemoStep(null);
    latest.current.onDemoEnd?.();
  }, []);

  // sparkles: one burst per key
  const [sparkles, setSparkles] = useState<ActiveSparkle[]>([]);
  useEffect(() => {
    if (!sparkle) return;
    setSparkles((s) => (s.some((a) => a.key === sparkle.key) ? s : [...s, { key: sparkle.key, squares: sparkle.squares }]));
    // every glint has faded by ~900 ms
    const t = setTimeout(() => setSparkles((s) => s.filter((a) => a.key !== sparkle.key)), 1000);
    return () => clearTimeout(t);
  }, [sparkle]);

  const blocked = !!promotion || !!demo;
  const pieceAt = useCallback((sq: Square): PieceSymbol | null => (placement.get(sq)?.[1] as PieceSymbol | undefined) ?? null, [placement]);
  const isOwnPiece = useCallback(
    (sq: Square) => (latest.current.isOwnPiece ? latest.current.isOwnPiece(sq) : placement.get(sq)?.[0] === sideToMove),
    [placement, sideToMove],
  );
  const pointer = usePointerMoves(boardRef, fieldRef, {
    S,
    x,
    y,
    orientation,
    interactive: props.interactive && !blocked,
    selected,
    isOwnPiece,
    legalTargets: props.legalTargets,
    pieceAt,
    onSelect: props.onSelect,
    onMove: props.onMove,
    onSound: props.onSound,
    onDragStart: (from, p, kind) => motion.dragStart(from, p, kind),
    onDrag: (from, p) => motion.drag(from, p),
    onDrop: (from, to) => motion.drop(from, to),
    onReturn: (from, tok) => motion.returnHome(from, tok),
  });

  const legal = selected && props.interactive && !blocked && placement.has(selected) ? props.legalTargets(selected) : [];
  const demoMarks = demo && demoStep ? demoStep.marks : NO_MARKS;
  const shown = useMemo(() => limitMarks([...(marks ?? []), ...demoMarks]), [marks, demoMarks]);
  const promotionColor = promotion ? (base.get(promotion.from)?.[0] as Color | undefined) : undefined;

  const style = { left: x, top: y, width: B, height: B, '--S': `${S}px`, '--frame': `${frame}px` } as CSSProperties;
  return (
    <div className="board" ref={boardRef} data-testid="board" data-orientation={orientation} role="group" aria-label="Chess board" style={style}>
      <BoardWood B={B} frame={frame} />
      <div className="board-bevel" aria-hidden="true" />
      <div className="board-bevel-crease" aria-hidden="true" />
      <MarkDefsSvg ids={ids} S={S} />
      <ShadowFilterDefs ids={filters} />
      {props.coordinates !== false && <Coordinates S={S} frame={frame} orientation={orientation} />}
      <div className="field-inlay" aria-hidden="true" style={{ left: frame, top: frame, width: 8 * S, height: 8 * S }} />
      <div className="field" ref={fieldRef} style={{ left: frame, top: frame, width: 8 * S, height: 8 * S }}>
        <Squares S={S} orientation={orientation} />
        <MarksUnder
          S={S}
          orientation={orientation}
          ids={ids}
          marks={shown}
          lastMove={props.lastMove}
          check={props.check && props.check !== tipped ? props.check : null}
          selected={selected && placement.has(selected) ? selected : null}
          legal={legal}
          hover={pointer.hover}
        />
        <div className="fx-under">
          {dust.map((d) => {
            const o = squareOrigin(d.square, S, orientation);
            return <CaptureRipple key={d.id} x={o.x + S / 2} y={o.y + BASE * S} S={S} />;
          })}
        </div>
        <PieceShadows
          pieces={tracking.pieces}
          exiting={tracking.exiting}
          motion={motion}
          filters={filters}
          tipped={tipped}
          hidden={demo ? demoStep?.hide : undefined}
          dim={!!demo && !!demoStep?.dim}
        />
        <PiecesLayer
          pieces={tracking.pieces}
          exiting={tracking.exiting}
          motion={motion}
          wobble={wobble}
          tipped={tipped}
          dim={!!demo && !!demoStep?.dim}
          hidden={demo ? demoStep?.hide : undefined}
        />
        <MarksOver S={S} orientation={orientation} ids={ids} uid={`b${uid}`} marks={shown} />
        <Ghosts marks={shown} S={S} orientation={orientation} />
        <div className="fx-over">
          {dust.map((d) => {
            const o = squareOrigin(d.square, S, orientation);
            return <DustMotes key={d.id} x={o.x + S / 2} y={o.y + BASE * S} S={S} seed={d.id * 31 + 7} />;
          })}
          {sparkles.flatMap((sp) =>
            sp.squares.map((sq, i) => {
              const o = squareOrigin(sq, S, orientation);
              return (
                <Sparkle key={`${sp.key}-${sq}`} rect={{ x: o.x, y: o.y, width: S, height: S }} seed={sp.key * 13 + i} />
              );
            }),
          )}
        </div>
        {demo && <DemoLayer key={demoKey(demo)} script={demo} onStep={setDemoStep} onEnd={endDemo} />}
        {promotion && promotionColor && (
          <PromotionPicker
            square={promotion.to}
            color={promotionColor}
            S={S}
            orientation={orientation}
            onChoose={(p) => latest.current.onPromote?.(p)}
          />
        )}
      </div>
    </div>
  );
}

const demoKeys = new WeakMap<DemoScript, number>();
let demoSerial = 0;
function demoKey(d: DemoScript): number {
  let k = demoKeys.get(d);
  if (k === undefined) {
    k = ++demoSerial;
    demoKeys.set(d, k);
  }
  return k;
}
