// The promotion picker (DESIGN.md 4.3): four pieces in a column that starts on the promotion square
// and runs back toward the player, each on a cream disc 0.92 S across, in the order queen, knight,
// rook, bishop. The rest of the board dims to 60%. A tap elsewhere puts the pawn back.
import type { Color, Square } from '../chess/types';
import { cellOf } from './geometry';
import { PIECE_IMAGES } from './pieceImages';
import type { PromotionPiece } from './types';

const ORDER: PromotionPiece[] = ['q', 'n', 'r', 'b'];
const NAMES: Record<PromotionPiece, string> = { q: 'queen', n: 'knight', r: 'rook', b: 'bishop' };

export interface PromotionPickerProps {
  /** the promotion square */
  square: Square;
  /** the promoting side */
  color: Color;
  S: number;
  orientation: Color;
  /** the chosen piece, or null when the player tapped elsewhere */
  onChoose(piece: PromotionPiece | null): void;
}

export function PromotionPicker({ square, color, S, orientation, onChoose }: PromotionPickerProps) {
  const { col, row } = cellOf(square, orientation);
  // the column runs from the promotion square back toward the player at the bottom
  const step = row <= 3 ? 1 : -1;
  const d = 0.92 * S;
  return (
    <>
      {/* a sibling of the picker, so its multiply blend reaches the squares and pieces below */}
      <div className="promo-dim" style={{ clipPath: columnHole(col, row, step, S) }} />
      <div
        className="promo"
        onPointerDown={(e) => {
          e.preventDefault();
          const choice = (e.target as Element).closest<HTMLElement>('[data-choice]')?.dataset.choice as PromotionPiece | undefined;
          onChoose(choice ?? null);
        }}
      >
        {ORDER.map((p, i) => {
          const r = row + i * step;
          return (
            <button
              key={p}
              type="button"
              className="promo-choice"
              data-choice={p}
              data-testid={`promo-${p}`}
              data-kid-target=""
              aria-label={NAMES[p]}
              style={{
                left: col * S + (S - d) / 2,
                top: r * S + (S - d) / 2,
                width: d,
                height: d,
                animationDelay: `${i * 40}ms`,
              }}
              onClick={(e) => {
                // keyboard only: a pointer already chose on pointerdown
                if (e.detail === 0) onChoose(p);
              }}
            >
              <img src={PIECE_IMAGES[`${color}${p}`]} alt="" draggable={false} />
            </button>
          );
        })}
      </div>
    </>
  );
}

/** a clip path that dims the whole field except the column of four squares */
function columnHole(col: number, row: number, step: number, S: number): string {
  const top = (step > 0 ? row : row - 3) * S;
  const x0 = col * S;
  const x1 = x0 + S;
  const y0 = top;
  const y1 = top + 4 * S;
  const W = 8 * S;
  // outer rectangle clockwise, inner hole counter-clockwise (evenodd)
  return `path(evenodd, 'M0 0 H${W} V${W} H0 Z M${x0} ${y0} V${y1} H${x1} V${y0} Z')`;
}
