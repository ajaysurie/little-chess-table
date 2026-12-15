// The shelf (DESIGN.md 2.1, 3.5, 4.4, 8.3, 8.4): four round wooden buttons with line icons, Take back,
// Practice, Secrets (the medallion itself) and New game, with 13 px labels under them in landscape.
// New game during a game needs two taps: the first changes its label to "Start over?" and rings it in
// brass for 3 s. In practice the Practice label reads "Back to my game". The Secrets button glints once
// when a badge tucks into it.
import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Sparkle } from '../board/Effects';
import { motionPrefs } from '../board/motion';
import type { Rect } from '../layout/computeLayout';
import { useBlip } from '../ui/hooks';
import { CheckerIcon, ShieldIcon, TakeBackIcon } from '../ui/icons';
import { Medallion } from '../ui/Medallion';
import { Pressable } from '../ui/Pressable';

export interface ShelfProps {
  /** the four buttons: Take back, Practice, Secrets, New game */
  slots: readonly Rect[];
  /** landscape: the y of the 20 px label row; null hides the labels (portrait) */
  labelTop: number | null;
  /** practice is open: the Practice button takes you back */
  inPractice?: boolean;
  /** during a game New game asks twice; after a finished game one tap is enough */
  newGameNeedsConfirm: boolean;
  takeBackDisabled?: boolean;
  /** portrait during a nudge: shown at 28% and inactive */
  inactive?: boolean;
  /** landscape during a nudge: the prompt buttons use the shelf's space */
  hidden?: boolean;
  /** buttons a badge lies over (portrait): they fade away until it tucks */
  veiled?: readonly number[];
  /** a new value glints the Secrets button once */
  secretsGlintKey?: number | string | null;
  onTakeBack(): void;
  onPractice(): void;
  onSecrets(): void;
  onNewGame(): void;
}

const CONFIRM_MS = 3000;

export function Shelf(props: ShelfProps) {
  const { slots, labelTop, inPractice, newGameNeedsConfirm, takeBackDisabled, inactive, hidden, veiled, secretsGlintKey } = props;
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [confirming]);
  useEffect(() => {
    if (!newGameNeedsConfirm) setConfirming(false);
  }, [newGameNeedsConfirm]);
  const glint = useBlip(secretsGlintKey, 1300);

  const newGame = () => {
    if (!newGameNeedsConfirm || confirming) {
      setConfirming(false);
      props.onNewGame();
    } else {
      setConfirming(true);
    }
  };

  const buttons: { key: string; testId: string; label: string; icon: ReactNode; onPress(): void; disabled?: boolean; extra?: string }[] = [
    { key: 'back', testId: 'shelf-back', label: 'Take back', icon: <TakeBackIcon size={28} stroke={2.3} />, onPress: props.onTakeBack, disabled: takeBackDisabled },
    { key: 'practice', testId: 'shelf-practice', label: inPractice ? 'Back to my game' : 'Practice', icon: <ShieldIcon size={28} stroke={2.3} />, onPress: props.onPractice },
    { key: 'secrets', testId: 'shelf-secrets', label: 'Secrets', icon: null, onPress: props.onSecrets, extra: glint ? 'glint' : '' },
    { key: 'new', testId: 'shelf-new', label: confirming ? 'Start over?' : 'New game', icon: <CheckerIcon size={28} stroke={2.3} />, onPress: newGame, extra: confirming ? 'confirming' : '' },
  ];

  const cls = `shelf${hidden ? ' hidden' : ''}${inactive ? ' inactive' : ''}`;
  return (
    <div className={cls} aria-hidden={hidden ? true : undefined}>
      {buttons.map((b, i) => {
        const r = slots[i];
        if (!r) return null;
        const inlineConfirm = b.key === 'new' && confirming && r.width < 60;
        const style: CSSProperties = { left: r.x, top: r.y, width: r.width, height: r.height };
        return (
          <div key={b.key} className={veiled?.includes(i) ? 'shelf-slot veiled' : 'shelf-slot'}>
            <Pressable
              className={`wood-round shelf-button${b.extra ? ` ${b.extra}` : ''}`}
              kid
              testId={b.testId}
              aria-label={b.label}
              disabled={b.disabled || inactive || hidden}
              style={style}
              onPress={b.onPress}
            >
              <span className="round-grain" aria-hidden="true" />
              {b.key === 'secrets' ? <Medallion size={Math.round(r.width * 0.76)} className="shelf-medallion" /> : inlineConfirm ? b.label : b.icon}
              {b.key === 'secrets' && <span className="medallion-sheen" aria-hidden="true" />}
            </Pressable>
            {b.key === 'secrets' && glint && !motionPrefs.reduced && (
              <div className="shelf-sparkle" style={{ left: r.x, top: r.y, width: r.width, height: r.height }}>
                <Sparkle rect={{ x: -10, y: -10, width: r.width + 20, height: r.height + 20 }} seed={String(secretsGlintKey).length * 5 + 3} count={6} />
              </div>
            )}
            {labelTop !== null ? (
              <span
                key={b.label}
                className={`shelf-label${b.key === 'new' && confirming ? ' asking' : ''}`}
                style={{ left: r.x + r.width / 2, top: labelTop }}
              >
                {b.label}
              </span>
            ) : (
              b.key === 'new' &&
              !inlineConfirm && confirming && (
                <span className="shelf-chip" style={{ left: r.x + r.width / 2, top: r.y + r.height + 4 }}>
                  Start over?
                </span>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}
