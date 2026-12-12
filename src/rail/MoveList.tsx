// Grown-Up Mode, the quiet zone at rest (DESIGN.md 8.6): the opening's name in Fraunces with its
// variation and ECO code, one idea line, and the moves in two columns of numbered pairs. The latest
// move sits on the last-move tint; tap a move to see that position (any touch on the board returns to
// the live game). Confirmed tactics show as small tags on their move.
import { useLayoutEffect, useRef } from 'react';
import { movePairs, splitOpening } from './railLogic';
import type { MoveCell, MoveEntry } from './railLogic';

export interface OpeningNameProps {
  /** the table's name, e.g. "Italian Game: Giuoco Pianissimo" */
  name: string;
  eco: string;
  /** the Appendix C idea line for the family, if there is one */
  idea?: string | null;
  /** portrait: one line, no idea */
  compact?: boolean;
}

export function OpeningName({ name, eco, idea, compact }: OpeningNameProps) {
  const { family, variation } = splitOpening(name);
  return (
    <div className={compact ? 'opening compact' : 'opening'}>
      <div className="opening-head">
        <span className="opening-name" data-testid="opening-name">
          {family}
        </span>
        {compact && <span className="opening-sub">{[variation, eco].filter(Boolean).join(' · ')}</span>}
      </div>
      {!compact && <div className="opening-sub">{[variation, eco].filter(Boolean).join(' · ')}</div>}
      {!compact && idea && <p className="opening-idea">{idea}</p>}
    </div>
  );
}

export interface MoveListProps {
  moves: readonly MoveEntry[];
  /** the move number of the first entry */
  startMove?: number;
  /** the game began with Black to move: "1... e5" */
  blackFirst?: boolean;
  /** the move being looked at (a ply index), or null for the live game */
  viewing?: number | null;
  onView?(ply: number): void;
  /** pairs per line: 2 in the rail, more in a wide portrait card */
  columns?: number;
}

export function MoveList({ moves, startMove = 1, blackFirst = false, viewing = null, onView, columns = 2 }: MoveListProps) {
  const pairs = movePairs(moves, startMove, blackFirst);
  const last = moves.length - 1;
  const scroller = useRef<HTMLDivElement>(null);
  // keep the latest move in view
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && viewing === null) el.scrollTop = el.scrollHeight;
  }, [moves.length, viewing]);

  const cell = (c: MoveCell | null) => {
    if (!c) return <span className="move empty">{'…'}</span>;
    const cls = `move${c.ply === last ? ' latest' : ''}${c.ply === viewing ? ' viewing' : ''}`;
    return (
      <button type="button" className={cls} data-ply={c.ply} onClick={() => onView?.(c.ply)} disabled={!onView}>
        {c.san}
        {c.tags.map((t) => (
          <span key={t} className="move-tag">
            {t}
          </span>
        ))}
      </button>
    );
  };

  return (
    <div className="move-list" data-testid="move-list" ref={scroller} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {pairs.map((p) => (
        <div key={p.number} className="move-pair">
          <span className="move-number">{p.number}.</span>
          {cell(p.white)}
          {p.black ? cell(p.black) : null}
        </div>
      ))}
    </div>
  );
}
