// The opponent row (DESIGN.md 2.1, 3.2, 8.2, 8.4): the level token, the opponent's name in Fraunces and
// one status word. Tapping the token opens the opponent picker. In practice the row reads "Practice"
// and shows five small holes; a wooden peg drops into one after each position.
import { useRef } from 'react';
import type { CSSProperties } from 'react';
import type { Mode } from '../coach/types';
import { rectStyle } from '../layout/computeLayout';
import type { Rect } from '../layout/computeLayout';
import { useFitFont } from '../ui/hooks';
import { ShieldIcon } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import { LevelToken } from './LevelToken';
import type { Level } from './railLogic';

/** The status words of 2.1 and 8.4. */
export type OpponentStatus = 'your move' | 'thinking' | 'waiting for you' | 'setting up';

export interface PracticePegs {
  /** pegs already in their holes */
  filled: number;
  /** holes in a set (5) */
  total?: number;
}

export interface OpponentRowProps {
  rect: Rect;
  level: Level;
  /** "Sleepy Cub" */
  name: string;
  status: OpponentStatus | string;
  /** the token opens (or closes) the opponent picker */
  onTokenTap?(): void;
  pickerOpen?: boolean;
  /** in practice: "Practice" with five holes and the pegs so far */
  practice?: PracticePegs | null;
  /** quick Kid / Grown-up mode toggle right in the header */
  modeSwitch?: { mode: Mode; onToggle(): void } | null;
  /** the right edge the name must stay left of (the knob shares the corner) */
  maxRight?: number;
}

const TOKEN = 56;
const TOKEN_HIT = 60;

export function OpponentRow({ rect, level, name, status, onTokenTap, pickerOpen, practice, modeSwitch, maxRight }: OpponentRowProps) {
  const nameRef = useRef<HTMLDivElement>(null);
  const shownName = practice ? 'Practice' : name;
  // a long name steps down from Fraunces 25 rather than run under the knob
  useFitFont(nameRef, shownName, 25, 19);
  const textLeft = TOKEN + 14;
  const textWidth = Math.max(0, Math.min(rect.width, (maxRight ?? rect.x + rect.width) - rect.x) - textLeft);
  const style: CSSProperties = { ...rectStyle(rect) };
  const place: CSSProperties = { width: TOKEN_HIT, height: TOKEN_HIT, left: (TOKEN - TOKEN_HIT) / 2, top: (rect.height - TOKEN_HIT) / 2 };
  return (
    <div className="opponent-row" data-testid="opponent-row" style={style}>
      {practice ? (
        <span className="token-button" data-testid="level-token" style={place}>
          <span className="token token-practice" style={{ width: TOKEN, height: TOKEN }}>
            <span className="token-grain" />
            <ShieldIcon size={26} stroke={2.4} className="token-carving" />
          </span>
        </span>
      ) : onTokenTap ? (
        <Pressable
          className="token-button"
          kid
          testId="level-token"
          aria-label={`Opponent: ${name}. Change opponent`}
          aria-expanded={!!pickerOpen}
          data-open={pickerOpen ? '' : undefined}
          style={place}
          onPress={onTokenTap}
        >
          <LevelToken level={level} size={TOKEN} />
        </Pressable>
      ) : (
        <span className="token-button" data-testid="level-token" style={place}>
          <LevelToken level={level} size={TOKEN} />
        </span>
      )}
      <div className="opponent-text" style={{ left: textLeft, width: textWidth }}>
        <div className="opponent-head">
          <div className="opponent-name" ref={nameRef}>
            {shownName}
          </div>
          {!practice && modeSwitch && (
            <button
              type="button"
              className={`mode-pill${modeSwitch.mode === 'grownup' ? ' grownup' : ''}`}
              data-testid="mode-toggle"
              aria-label={`Currently ${modeSwitch.mode === 'grownup' ? 'Grown-up' : 'Kid'} mode. Tap to switch`}
              title={modeSwitch.mode === 'grownup' ? 'Switch to Kid mode' : 'Switch to Grown-up mode'}
              onClick={modeSwitch.onToggle}
            >
              {modeSwitch.mode === 'grownup' ? 'Grown-up' : 'Kid'}
            </button>
          )}
        </div>
        {practice ? (
          <PegHoles filled={practice.filled} total={practice.total ?? 5} />
        ) : (
          <div key={status} className="opponent-status">
            {status}
          </div>
        )}
      </div>
    </div>
  );
}

/** Five small holes; a wooden peg drops into each with a tiny bounce. Filled ones carry `data-testid="peg"`. */
export function PegHoles({ filled, total = 5 }: { filled: number; total?: number }) {
  return (
    <div className="peg-holes" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="peg-hole">
          {i < filled && <span className="peg" data-testid="peg" />}
        </span>
      ))}
    </div>
  );
}
