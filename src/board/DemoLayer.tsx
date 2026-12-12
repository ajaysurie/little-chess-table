// Ghost demos (DESIGN.md 8.3): ghost copies act a secret out over the real board for 3 to 5 seconds.
// Real pieces dim to 55%, a tap anywhere ends it, and the real position is never changed.
// Ghosts reuse the piece tracker and motion, so a ghost glides from step to step like a real piece.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Color, Square } from '../chess/types';
import type { Mark } from '../coach/types';
import { PIECE_IMAGES } from './pieceImages';
import { PieceMotion } from './pieceMotion';
import { usePieceTracking } from './Pieces';
import type { DemoScript, DemoStep, PieceCode } from './types';

const CODES = new Set(['wk', 'wq', 'wr', 'wb', 'wn', 'wp', 'bk', 'bq', 'br', 'bb', 'bn', 'bp']);

function ghostPlacement(marks: readonly Mark[], useFrom: boolean): Map<Square, PieceCode> {
  const p = new Map<Square, PieceCode>();
  for (const m of marks) {
    if (m.type !== 'ghost' || !m.square || !m.piece || !CODES.has(m.piece)) continue;
    p.set(useFrom && m.from ? m.from : m.square, m.piece as PieceCode);
  }
  return p;
}

/**
 * Ghost pieces at 55%: every `ghost` mark with a square and a piece code. A ghost with `from` starts
 * there and glides to its square; a ghost already on the board glides on from step to step.
 * Always mounted, so the first ghosts of a demo fade in.
 */
export function Ghosts({ marks, S, orientation }: { marks: readonly Mark[]; S: number; orientation: Color }) {
  const gone = useRef<(id: string) => void>(() => {});
  const [motion] = useState(
    () =>
      new PieceMotion(
        {
          sound() {},
          dust() {},
          gone: (id) => gone.current(id),
        },
        S,
        orientation,
      ),
  );
  useLayoutEffect(() => motion.setGeometry(S, orientation), [motion, S, orientation]);

  const start = useMemo(() => ghostPlacement(marks, true), [marks]);
  const end = useMemo(() => ghostPlacement(marks, false), [marks]);
  const [shown, setShown] = useState<Map<Square, PieceCode>>(end);
  useLayoutEffect(() => {
    const moving = [...start.keys()].some((sq) => !end.has(sq)) || start.size !== end.size;
    if (!moving) {
      setShown(end);
      return;
    }
    // first stand on `from`, then glide to the square on the next frame
    setShown(start);
    const frame = requestAnimationFrame(() => setShown(end));
    return () => cancelAnimationFrame(frame);
  }, [start, end]);

  const { pieces, exiting, markGone } = usePieceTracking(shown, motion);
  gone.current = markGone;
  const live = new Set(pieces.map((p) => p.id));
  const all = [...pieces, ...exiting.filter((p) => !live.has(p.id))];
  return (
    <div className="ghosts" aria-hidden="true">
      {all.map((p) => (
        <div
          key={p.id}
          className="piece ghost"
          data-ghost={p.square}
          data-sq={p.square}
          data-piece={p.code}
          data-exiting={live.has(p.id) ? undefined : '1'}
          ref={motion.ref(p.id, 'root')}
        >
          <img src={PIECE_IMAGES[p.code]} alt="" draggable={false} />
        </div>
      ))}
    </div>
  );
}

export interface DemoLayerProps {
  script: DemoScript;
  /** the step now showing (null before the first one) */
  onStep(step: DemoStep | null): void;
  /** the demo ran to its end, or a tap ended it */
  onEnd(): void;
}

/** Runs a demo script's timeline and catches the tap that ends it. Renders the `demo` test id. */
export function DemoLayer({ script, onStep, onEnd }: DemoLayerProps) {
  const cb = useRef({ onStep, onEnd });
  cb.current = { onStep, onEnd };
  useEffect(() => {
    const steps = [...script.steps].sort((a, b) => a.atMs - b.atMs);
    const timers = steps.map((step) => setTimeout(() => cb.current.onStep(step), Math.max(0, step.atMs)));
    const end = setTimeout(() => cb.current.onEnd(), Math.max(0, script.durationMs));
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(end);
      cb.current.onStep(null);
    };
  }, [script]);
  return (
    <div
      className="demo"
      data-testid="demo"
      onPointerDown={(e) => {
        e.preventDefault();
        cb.current.onEnd();
      }}
    />
  );
}
