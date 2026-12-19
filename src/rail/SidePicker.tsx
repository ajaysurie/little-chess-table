// Starting a game (DESIGN.md 4.4): "Which pieces do you want?" A light king and a dark king stand on
// two cream plinths; tap one. Also offers an optional "Learn an opening" picker for 6 classic openings.
import { useState } from 'react';
import type { Color } from '../chess/types';
import { OPENING_LESSONS } from '../chess/openingLessons';
import type { OpeningLessonId } from '../chess/openingLessons';
import { PIECE_IMAGES } from '../board/pieceImages';
import type { Opponent } from '../game/history';
import { Pressable } from '../ui/Pressable';

/** The start of a game: the computer or a friend, and whether Ollie helps in a friend game. */
export interface OpponentChoice {
  value: Opponent;
  onChange(opponent: Opponent): void;
  ollieHelps: boolean;
  onOllieHelps(on: boolean): void;
}

const CHOICES: readonly { value: Opponent; label: string }[] = [
  { value: 'computer', label: 'Computer' },
  { value: 'friend', label: 'A friend' },
];

export interface SidePickerProps {
  opponent?: OpponentChoice;
  onPick(side: Color): void;
  onPickOpening?(id: OpeningLessonId): void;
  /** plinth diameter */
  size?: number;
  /** space between the two plinths */
  gap?: number;
}

export function SidePicker({ opponent, onPick, onPickOpening, size = 84, gap = 28 }: SidePickerProps) {
  const [showOpenings, setShowOpenings] = useState(false);

  return (
    <div className="side-picker-wrap">
      {!showOpenings ? (
        <>
          {opponent && (
            <div className="segmented opponent-choice" role="radiogroup" aria-label="Play against">
              {CHOICES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={c.value === opponent.value}
                  className={c.value === opponent.value ? 'seg on' : 'seg'}
                  data-testid={`play-${c.value}`}
                  onClick={() => c.value !== opponent.value && opponent.onChange(c.value)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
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
          {opponent?.value === 'friend' && (
            <button
              type="button"
              className="ollie-helps"
              role="switch"
              aria-checked={opponent.ollieHelps}
              data-testid="ollie-helps"
              onClick={() => opponent.onOllieHelps(!opponent.ollieHelps)}
            >
              Ollie helps my side
              <span className={opponent.ollieHelps ? 'switch on' : 'switch'} aria-hidden="true">
                <span className="switch-knob" />
              </span>
            </button>
          )}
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
