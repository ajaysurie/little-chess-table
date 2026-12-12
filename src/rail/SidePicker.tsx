// Starting a game (DESIGN.md 4.4): "Which pieces do you want?" A light king and a dark king stand on
// two cream plinths; tap one. Picking dark turns the board and the opponent moves first.
import type { Color } from '../chess/types';
import { PIECE_IMAGES } from '../board/pieceImages';
import { Pressable } from '../ui/Pressable';

export interface SidePickerProps {
  onPick(side: Color): void;
  /** plinth diameter */
  size?: number;
  /** space between the two plinths */
  gap?: number;
}

export function SidePicker({ onPick, size = 84, gap = 28 }: SidePickerProps) {
  return (
    <div className="side-picker" style={{ gap }}>
      {(['w', 'b'] as const).map((side) => (
        <Pressable
          key={side}
          className="side-king"
          kid
          testId={`side-${side}`}
          aria-label={side === 'w' ? 'Light pieces' : 'Dark pieces'}
          style={{ width: size, height: size }}
          onPress={() => onPick(side)}
        >
          <img src={PIECE_IMAGES[`${side}k`]} alt="" draggable={false} />
        </Pressable>
      ))}
    </div>
  );
}
