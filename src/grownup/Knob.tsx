// The knob (DESIGN.md 2.3, 3.5, 8.5): the way into the Grown-Up corner, small on purpose. A 34 px disc
// in the level token's wood with a brass ring, at 80% opacity, 16 from the right and 14 from the top,
// with a 48 px hit area. Hold it 2 seconds: a brass arc fills around it; letting go early cancels.
// While the corner is open a tap closes it. A small brass dot appears when the microphone was blocked.
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Rect } from '../layout/computeLayout';
import { useUiSound } from '../ui/sound';
import '../styles/corner.css';

export interface KnobProps {
  /** the 34 px disc */
  rect: Rect;
  /** the 48 px hit area */
  hitRect: Rect;
  open: boolean;
  /** the microphone was blocked: a small brass dot */
  blockedDot?: boolean;
  onOpen(): void;
  onClose(): void;
  /** default 2000 */
  holdMs?: number;
}

export function Knob({ rect, hitRect, open, blockedDot, onOpen, onClose, holdMs = 2000 }: KnobProps) {
  const play = useUiSound();
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // the press that opened the corner must not close it again when the finger lifts
  const openedByThisPress = useRef(false);
  const latest = useRef({ onOpen, onClose, open });
  latest.current = { onOpen, onClose, open };

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(() => () => cancel(), []);

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* a pointer the browser no longer tracks: the press still works without capture */
    }
    openedByThisPress.current = false;
    if (latest.current.open) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      openedByThisPress.current = true;
      setHolding(false);
      play('press');
      latest.current.onOpen();
    }, holdMs);
  };
  const onPointerUp = () => {
    if (openedByThisPress.current) {
      openedByThisPress.current = false;
      return;
    }
    if (latest.current.open && !timer.current) {
      latest.current.onClose();
      return;
    }
    cancel();
  };

  // the arc sits 4 px outside the disc
  const r = rect.width / 2 + 4;
  const c = 2 * Math.PI * r;
  const size = 2 * (r + 3);
  return (
    <button
      type="button"
      className={`knob${open ? ' open' : ''}${holding ? ' holding' : ''}`}
      data-testid="knob"
      aria-label={open ? 'Close the grown-up corner' : 'Grown-up corner: hold for 2 seconds'}
      aria-expanded={open}
      style={{ left: hitRect.x, top: hitRect.y, width: hitRect.width, height: hitRect.height }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        // desktop: Enter opens or closes it straight away
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (latest.current.open) latest.current.onClose();
          else latest.current.onOpen();
        }
      }}
    >
      <span className="knob-disc" style={{ width: rect.width, height: rect.height }}>
        <span className="token-grain" />
      </span>
      <svg className="knob-arc" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={c}
          // fills in 2 s while held, stays full while the corner is open, slips back on an early release
          style={{ strokeDashoffset: holding || open ? 0 : c, transitionDuration: holding ? `${holdMs}ms` : '220ms' }}
        />
      </svg>
      {blockedDot && <span className="knob-dot" />}
    </button>
  );
}
