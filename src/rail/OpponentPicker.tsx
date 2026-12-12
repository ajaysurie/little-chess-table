// Choosing an opponent (DESIGN.md 4.4, 8.2): the five tokens with their names, in the quiet zone. The
// names are the only characters. Moving up or down: after three wins (or losses) in a row the next new
// game shows the next token beside the current one, "{Fox} would like to play you.", and the player
// taps either. Nothing changes by itself and no counts are shown.
import type { CSSProperties } from 'react';
import { Pressable } from '../ui/Pressable';
import { LevelToken } from './LevelToken';
import { LEVELS, OPPONENTS } from './railLogic';
import type { Level } from './railLogic';

export interface OpponentPickerProps {
  current: Level;
  onPick(level: Level): void;
  /** names by level (default: Sleepy Cub, Curious Fox, Steady Badger, Sharp Hawk, Wise Owl) */
  names?: Partial<Record<Level, string>>;
  /** the space it has: three to a line in the rail, five in a row in a wide card */
  width: number;
  /** token diameter (52 in the rail, smaller in the portrait card) */
  tokenSize?: number;
  exiting?: boolean;
}

export function OpponentPicker({ current, onPick, names, width, tokenSize = 52, exiting }: OpponentPickerProps) {
  const perLine = width >= 6 * 74 + 5 * 10 ? 6 : 3;
  const cell = Math.floor((width - (perLine - 1) * 12) / perLine);
  return (
    <div className={`picker${exiting ? ' exiting' : ''}`} role="group" aria-label="Choose an opponent">
      {LEVELS.map((level, i) => (
        <Pressable
          key={level}
          className={level === current ? 'picker-cell current' : 'picker-cell'}
          kid
          testId={`opponent-${level}`}
          aria-pressed={level === current}
          style={{ width: cell, animationDelay: `${i * 40}ms` } as CSSProperties}
          onPress={() => onPick(level)}
        >
          <span className="picker-token">
            <LevelToken level={level} size={tokenSize} />
          </span>
          <span className="picker-name">{names?.[level] ?? OPPONENTS[level].name}</span>
          <span className="picker-sub">{OPPONENTS[level].subtitle}</span>
        </Pressable>
      ))}
    </div>
  );
}

export interface LadderOfferProps {
  current: Level;
  offered: Level;
  /** "Curious Fox would like to play you." (ladder.up) or "Sleepy Cub wants a game." (ladder.down) */
  line?: string | null;
  names?: Partial<Record<Level, string>>;
  onPick(level: Level): void;
  /** portrait: each token beside its name, one short row */
  compact?: boolean;
  exiting?: boolean;
}

export function LadderOffer({ current, offered, line, names, onPick, compact, exiting }: LadderOfferProps) {
  const order = offered > current ? [current, offered] : [offered, current];
  return (
    <div className={`ladder${compact ? ' compact' : ''}${exiting ? ' exiting' : ''}`}>
      {line && <p className="ladder-line">{line}</p>}
      <div className="ladder-tokens">
        {order.map((level) => (
          <Pressable
            key={level}
            className={level === offered ? 'picker-cell offered' : 'picker-cell'}
            kid
            testId={`ladder-${level}`}
            onPress={() => onPick(level)}
          >
            <span className="picker-token">
              <LevelToken level={level} size={compact ? 48 : 56} />
            </span>
            <span className="picker-name">{names?.[level] ?? OPPONENTS[level].name}</span>
          </Pressable>
        ))}
      </div>
    </div>
  );
}
