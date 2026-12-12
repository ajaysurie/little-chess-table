// The pieces and their board shadows (DESIGN.md 3.4). React keeps one element per tracked piece
// (stable ids from pieceTracker); PieceMotion moves them. A captured piece stays in the same keyed
// list until its fade ends, so its element is never remounted mid-animation.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Square } from '../chess/types';
import { BASE_HALF_WIDTH, PIECE_IMAGES } from './pieceImages';
import type { PieceMotion } from './pieceMotion';
import { initialTrack, placementKey, trackPieces } from './pieceTracker';
import type { Placement, TrackResult, TrackedPiece, TrackedState } from './pieceTracker';

const NAMES: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export interface ShadowFilters {
  tight: string;
  soft: string;
  wide: string;
}

interface TrackBox {
  state: TrackedState;
  diff: TrackResult | null;
  serial: number;
  /** removed pieces still fading out; they stay in the same keyed list as the live ones */
  exiting: readonly TrackedPiece[];
}

export interface PieceTracking {
  pieces: readonly TrackedPiece[];
  exiting: readonly TrackedPiece[];
  /** a removed piece finished fading: drop its element */
  markGone(id: string): void;
}

/** Keeps piece identities in step with the placement and hands each diff to the motion. */
export function usePieceTracking(placement: Placement, motion: PieceMotion): PieceTracking {
  const key = placementKey(placement);
  const [track, setTrack] = useState<TrackBox>(() => ({ state: initialTrack(placement), diff: null, serial: 0, exiting: [] }));
  let current = track;
  if (track.state.key !== key) {
    // derived during render (React's "previous render" pattern): pure, so a double render agrees
    const diff = trackPieces(track.state, placement);
    const removedIds = new Set(diff.removed.map((r) => r.id));
    current = {
      state: diff.state,
      diff,
      serial: track.serial + 1,
      exiting: [...track.exiting.filter((p) => !removedIds.has(p.id)), ...diff.removed],
    };
    setTrack(current);
  }
  const done = useRef(0);
  useLayoutEffect(() => {
    if (!track.diff || track.serial === done.current) return;
    done.current = track.serial;
    motion.applyDiff(track.diff);
  }, [track, motion]);
  const markGone = useCallback((id: string) => {
    setTrack((t) => (t.exiting.some((p) => p.id === id) ? { ...t, exiting: t.exiting.filter((p) => p.id !== id) } : t));
  }, []);
  return { pieces: current.state.pieces, exiting: current.exiting, markGone };
}

export function PieceShadows({ pieces, exiting, motion, filters, tipped, hidden, dim }: {
  pieces: readonly TrackedPiece[];
  exiting: readonly TrackedPiece[];
  motion: PieceMotion;
  filters: ShadowFilters;
  tipped?: Square | null;
  hidden?: readonly Square[];
  dim?: boolean;
}) {
  const live = new Set(pieces.map((p) => p.id));
  const all = [...pieces, ...exiting.filter((p) => !live.has(p.id))];
  return (
    <div className={dim ? 'piece-shadows dim' : 'piece-shadows'} aria-hidden="true">
      {all.map((p) => {
        const gone = !live.has(p.id);
        const hw = BASE_HALF_WIDTH[p.code[1] as keyof typeof BASE_HALF_WIDTH];
        const cls = ['piece-shadow', !gone && tipped === p.square ? 'tipped' : '', !gone && hidden?.includes(p.square) ? 'hidden' : ''].filter(Boolean).join(' ');
        return (
          <div key={p.id} className={cls} data-sq={p.square} data-piece={p.code} data-exiting={gone ? '1' : undefined} ref={motion.ref(p.id, 'shadow')}>
            <svg className="ps-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
              <g className="ps-ambient">
                <ellipse cx="50" cy="90.4" rx={hw + 9} ry="7.4" fill="rgb(40,24,12)" fillOpacity="0.13" filter={`url(#${filters.wide})`} />
                <ellipse cx="50" cy="89.5" rx={hw + 3} ry="4.6" fill="rgb(40,24,12)" fillOpacity="0.3" filter={`url(#${filters.soft})`} />
              </g>
              <g className="ps-contact">
                <ellipse cx="50" cy="89.7" rx={hw + 0.8} ry="2.3" fill="rgb(26,15,7)" fillOpacity="0.38" filter={`url(#${filters.tight})`} />
              </g>
              {/* the softer, larger shadow of a lifted piece; it fades in as the piece rises */}
              <g className="ps-lift" opacity="0">
                <ellipse cx="50" cy="91" rx={hw + 7} ry="7.5" fill="rgb(40,24,12)" fillOpacity="0.2" filter={`url(#${filters.wide})`} />
              </g>
              {p.code[1] === 'k' && (
                <ellipse className="ps-lying" cx="116" cy="90.5" rx="47" ry="6.6" fill="rgb(40,24,12)" fillOpacity="0.28" filter={`url(#${filters.soft})`} />
              )}
            </svg>
          </div>
        );
      })}
    </div>
  );
}

export function PiecesLayer({ pieces, exiting, motion, wobble, tipped, dim, hidden }: {
  pieces: readonly TrackedPiece[];
  exiting: readonly TrackedPiece[];
  motion: PieceMotion;
  wobble?: { square: Square; key: number } | null;
  tipped?: Square | null;
  dim?: boolean;
  hidden?: readonly Square[];
}) {
  const live = new Set(pieces.map((p) => p.id));
  const all = [...pieces, ...exiting.filter((p) => !live.has(p.id))];
  return (
    <div className={dim ? 'pieces dim' : 'pieces'}>
      {all.map((p) => {
        const gone = !live.has(p.id);
        return (
          <PieceView
            key={p.id}
            piece={p}
            gone={gone}
            motion={motion}
            wobbleKey={!gone && wobble?.square === p.square ? wobble.key : null}
            tipped={!gone && tipped === p.square}
            hidden={!gone && !!hidden?.includes(p.square)}
          />
        );
      })}
    </div>
  );
}

function PieceView({ piece, gone, motion, wobbleKey, tipped, hidden }: {
  piece: TrackedPiece;
  gone: boolean;
  motion: PieceMotion;
  wobbleKey: number | null;
  tipped: boolean;
  hidden: boolean;
}) {
  const img = useRef<HTMLImageElement>(null);
  // each new wobble key plays the wobble again from the start
  useLayoutEffect(() => {
    const el = img.current;
    if (wobbleKey === null || !el) return;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }, [wobbleKey]);
  const cls = ['piece', wobbleKey !== null ? 'wobble' : '', tipped ? 'tipped' : '', hidden ? 'hidden' : '', gone ? 'exiting' : '']
    .filter(Boolean)
    .join(' ');
  const color = piece.code[0] === 'w' ? 'white' : 'black';
  return (
    <div
      className={cls}
      data-testid={gone ? undefined : `piece-${piece.square}`}
      data-piece={piece.code}
      data-sq={piece.square}
      data-exiting={gone ? '1' : undefined}
      role="img"
      aria-label={gone ? undefined : `${color} ${NAMES[piece.code[1]]} on ${piece.square}`}
      aria-hidden={gone ? true : undefined}
      ref={motion.ref(piece.id, 'root')}
    >
      <img ref={img} src={PIECE_IMAGES[piece.code]} alt="" draggable={false} decoding="sync" />
    </div>
  );
}
