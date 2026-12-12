// The captured pieces (DESIGN.md 2.1, 2.2, 3.7). Landscape: the 64 px column left of the board, 30 px
// pieces two to a row; the top half holds what the opponent took, the bottom half what the player
// took, each pile growing from its own end. Portrait: two 26 px rows, the opponent's under the
// opponent's name and the player's along the top inside edge of the card. A new piece slides in over
// 180 ms. Kid Mode shows no counts; Grown-Up Mode adds the point difference ("+2") beside the
// larger pile.
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { PIECE_IMAGES } from '../board/pieceImages';
import type { Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { capturedDifference, capturedPile } from './railLogic';
import type { CapturedCode, CapturedItem } from './railLogic';

export interface CapturedProps {
  layoutMode: 'landscape' | 'portrait';
  /** landscape: the column's top half; portrait: the row under the opponent's name */
  opponentRect: Rect;
  /** landscape: the column's bottom half; portrait: the row inside the card */
  playerRect: Rect;
  /** pieces the opponent took (the player's colour), in the order taken */
  byOpponent: readonly CapturedCode[];
  /** pieces the player took */
  byPlayer: readonly CapturedCode[];
  /** Grown-Up Mode: "+N" beside the larger pile */
  showDifference?: boolean;
  /** a newly taken piece finished sliding in: the moment for the `tray` sound */
  onArrive?(code: CapturedCode): void;
  /** portrait: the player's row steps aside while the card body needs its space */
  hidePlayerRow?: boolean;
}

const COLUMN_PIECE = 30;
const COLUMN_PITCH = 27;
const ROW_PIECE = 26;

export function CapturedColumn({ layoutMode, opponentRect, playerRect, byOpponent, byPlayer, showDifference, onArrive, hidePlayerRow }: CapturedProps) {
  const diff = showDifference ? capturedDifference(byPlayer, byOpponent) : 0;
  const landscape = layoutMode === 'landscape';
  const Pile = landscape ? ColumnPile : RowPile;
  return (
    <>
      <Pile
        rect={opponentRect}
        items={capturedPile(byOpponent)}
        from={landscape ? 'top' : 'start'}
        diff={diff < 0 ? -diff : 0}
        testId="captured-opponent"
        onArrive={onArrive}
      />
      <Pile
        rect={playerRect}
        items={capturedPile(byPlayer)}
        from={landscape ? 'bottom' : 'start'}
        diff={diff > 0 ? diff : 0}
        testId="captured-player"
        veiled={hidePlayerRow}
        onArrive={onArrive}
      />
    </>
  );
}

interface PileProps {
  rect: Rect;
  items: CapturedItem[];
  from: 'top' | 'bottom' | 'start';
  /** points ahead, shown as "+N" after the pile (0: nothing) */
  diff: number;
  testId: string;
  veiled?: boolean;
  onArrive?(code: CapturedCode): void;
}

/** False while a pile renders for the first time, so pieces already there (a restored game) stay still. */
function useSettled(): boolean {
  const settled = useRef(false);
  useEffect(() => {
    settled.current = true;
  }, []);
  return settled.current;
}

function Piece({ item, style, animate, onArrive }: { item: CapturedItem; style: CSSProperties; animate: boolean; onArrive?(code: CapturedCode): void }) {
  // decided once, when this piece first appears
  const [arriving] = useState(animate);
  return (
    <img
      className={arriving ? 'captured-piece arriving' : 'captured-piece'}
      src={PIECE_IMAGES[item.code]}
      alt=""
      draggable={false}
      data-piece={item.code}
      style={style}
      onAnimationEnd={arriving ? () => onArrive?.(item.code) : undefined}
    />
  );
}

/** Landscape: two to a row, 27 px apart (each piece's head overlaps the row above a little). */
function ColumnPile({ rect, items, from, diff, testId, onArrive }: PileProps) {
  const animate = useSettled();
  const left = (rect.width - 2 * COLUMN_PIECE - 2) / 2;
  const rows = Math.ceil(items.length / 2);
  const yOf = (row: number) => (from === 'top' ? 4 + row * COLUMN_PITCH : rect.height - COLUMN_PIECE - 4 - row * COLUMN_PITCH);
  return (
    <div className={`captured column ${from}`} style={rectStyle(rect)} data-testid={testId}>
      {items.map((item, i) => (
        <Piece
          key={item.key}
          item={item}
          animate={animate}
          onArrive={onArrive}
          style={{
            left: left + (i % 2) * (COLUMN_PIECE + 2),
            top: yOf(Math.floor(i / 2)),
            width: COLUMN_PIECE,
            height: COLUMN_PIECE,
            zIndex: from === 'top' ? i : 100 - i,
          }}
        />
      ))}
      {diff > 0 && (
        <span className="captured-diff" style={{ left: 0, width: rect.width, top: from === 'top' ? yOf(rows) + 6 : yOf(rows) + COLUMN_PIECE - 22 }}>
          +{diff}
        </span>
      )}
    </div>
  );
}

/** Portrait: one row, the pieces closer together within a kind and a little apart between kinds. */
function RowPile({ rect, items, diff, testId, veiled, onArrive }: PileProps) {
  const animate = useSettled();
  const xs: number[] = [];
  let x = 0;
  items.forEach((item, i) => {
    if (i > 0) x += item.code[1] === items[i - 1].code[1] ? ROW_PIECE * 0.62 : ROW_PIECE * 0.92;
    xs.push(x);
  });
  const end = items.length ? xs[xs.length - 1] + ROW_PIECE : 0;
  // squeeze a long row so it and its "+N" fit
  const k = end > rect.width - 34 ? (rect.width - 34 - ROW_PIECE) / Math.max(1, end - ROW_PIECE) : 1;
  return (
    <div className={veiled ? 'captured row veiled' : 'captured row'} style={rectStyle(rect)} data-testid={testId}>
      {items.map((item, i) => (
        <Piece key={item.key} item={item} animate={animate} onArrive={onArrive} style={{ left: xs[i] * k, top: 0, width: ROW_PIECE, height: ROW_PIECE, zIndex: i }} />
      ))}
      {diff > 0 && (
        <span className="captured-diff row" style={{ left: (items.length ? xs[xs.length - 1] * k + ROW_PIECE : 0) + 6, top: 2 }}>
          +{diff}
        </span>
      )}
    </div>
  );
}
