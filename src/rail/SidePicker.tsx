// Starting a game (DESIGN.md 4.4): "Which pieces do you want?" A light king and a dark king stand on
// two cream plinths; tap one. Also offers an optional "Learn an opening" picker for 6 classic openings.
import { useState } from 'react';
import type { Color } from '../chess/types';
import { OPENING_LESSONS } from '../chess/openingLessons';
import type { OpeningLessonId } from '../chess/openingLessons';
import { PIECE_IMAGES } from '../board/pieceImages';
import { Pressable } from '../ui/Pressable';

export interface SidePickerProps {
  onPick(side: Color): void;
  onPickOpening?(id: OpeningLessonId): void;
  /** plinth diameter */
  size?: number;
  /** space between the two plinths */
  gap?: number;
}

export function SidePicker({ onPick, onPickOpening, size = 84, gap = 28 }: SidePickerProps) {
  const [showOpenings, setShowOpenings] = useState(false);

  return (
    <div className="side-picker-wrap">
      {!showOpenings ? (
        <>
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
          {onPickOpening && (
            <button
              type="button"
              className="opening-launch-btn"
              data-testid="open-lessons"
              onClick={() => setShowOpenings(true)}
            >
              Learn an opening
            </button>
          )}
        </>
      ) : (
        <div className="opening-picker" data-testid="opening-picker">
          <div className="opening-picker-head">
            <span className="opening-picker-title">Pick an opening</span>
            <button type="button" className="opening-picker-back" onClick={() => setShowOpenings(false)}>
              Back
            </button>
          </div>
          <div className="opening-picker-grid">
            {OPENING_LESSONS.map((lesson) => (
              <Pressable
                key={lesson.id}
                className="opening-pill"
                testId={`lesson-${lesson.id}`}
                onPress={() => onPickOpening?.(lesson.id)}
              >
                <span className="opening-pill-name">{lesson.name}</span>
                <span className="opening-pill-side">{lesson.side === 'w' ? 'White' : 'Black'}</span>
              </Pressable>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
