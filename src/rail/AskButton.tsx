// The Ask Ollie button (DESIGN.md 3.5, 7.2): the only way to ask. Walnut with a brass ring, the
// microphone and "Ask Ollie" in cream. A tap opens the question tiles; a hold of 300 ms or more
// listens while held (up to 8 s) when the microphone is ready, and is a plain tap when it is not.
// While Ollie speaks, a press stops him. States: idle, listening (the ring breathes 3 to 7 px every
// 1.6 s), thinking ("Hmm" with three dots stepping every 400 ms), speaking.
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { MicIcon } from '../ui/icons';
import { useUiSound } from '../ui/sound';
import { TAP_HOLD, tapHold } from './railLogic';
import type { TapHoldOutput, TapHoldPhase } from './railLogic';

export type AskState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface AskButtonProps {
  rect: Rect;
  state: AskState;
  /** the microphone is on and ready: a hold listens. Otherwise a hold is a tap */
  micReady: boolean;
  /** "Point out tactics" found one: a small brass dot on the button */
  tacticDot?: boolean;
  /** the label at rest (default "Ask Ollie") */
  label?: string;
  disabled?: boolean;
  /** a tap: open or close the question tiles */
  onTap(): void;
  /** held 300 ms with the microphone ready: start listening */
  onHoldStart?(): void;
  /** released (or 8 s passed): stop listening and answer */
  onHoldEnd?(): void;
  /** pressed while Ollie speaks: stop the speech and close the card */
  onStop?(): void;
}

export function AskButton({ rect, state, micReady, tacticDot, label = 'Ask Ollie', disabled, onTap, onHoldStart, onHoldEnd, onStop }: AskButtonProps) {
  const play = useUiSound();
  const [pressed, setPressed] = useState(false);
  const phase = useRef<TapHoldPhase>({ kind: 'idle' });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const stopping = useRef(false);
  const latest = useRef({ onTap, onHoldStart, onHoldEnd, micReady });
  latest.current = { onTap, onHoldStart, onHoldEnd, micReady };

  const clearTimers = () => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const emit = (out: TapHoldOutput) => {
    const cb = latest.current;
    if (out === 'tap') cb.onTap();
    else if (out === 'hold-start') cb.onHoldStart?.();
    else if (out === 'hold-end') cb.onHoldEnd?.();
  };
  const step = (type: 'down' | 'up' | 'cancel' | 'time') => {
    const [next, out] = tapHold(phase.current, { type, now: performance.now() }, { ...TAP_HOLD, micReady: latest.current.micReady });
    phase.current = next;
    if (next.kind === 'idle') clearTimers();
    emit(out);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || e.button !== 0 || !e.isPrimary || phase.current.kind !== 'idle') return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* a pointer the browser no longer tracks: the press still works without capture */
    }
    setPressed(true);
    play('press');
    if (state === 'speaking') {
      stopping.current = true;
      onStop?.();
      return;
    }
    step('down');
    timers.current.push(
      setTimeout(() => step('time'), TAP_HOLD.holdMs),
      setTimeout(() => step('time'), TAP_HOLD.maxHoldMs + 5),
    );
  };
  const onPointerUp = () => {
    setPressed(false);
    if (stopping.current) {
      stopping.current = false;
      return;
    }
    step('up');
  };
  const onPointerCancel = () => {
    setPressed(false);
    stopping.current = false;
    step('cancel');
  };
  // keyboard (desktop): Enter or Space is a tap; a click with detail 0 comes from the keyboard
  const onClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (e.detail !== 0 || disabled) return;
    if (state === 'speaking') onStop?.();
    else onTap();
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ') e.preventDefault();
  };

  const halo = {
    '--halo-sx': ((rect.width + 6) / (rect.width + 14)).toFixed(4),
    '--halo-sy': ((rect.height + 6) / (rect.height + 14)).toFixed(4),
  } as CSSProperties;

  return (
    <div className="ask-wrap" style={{ ...rectStyle(rect), ...halo }}>
      {state === 'listening' && <span className="ask-halo" aria-hidden="true" />}
      <button
        type="button"
        className="ask press"
        data-testid="ask-coach"
        data-kid-target=""
        data-state={state}
        data-pressed={pressed ? '' : undefined}
        disabled={disabled}
        aria-label={state === 'speaking' ? 'Stop' : label}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={() => {
          if (phase.current.kind !== 'idle') onPointerCancel();
        }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span className="ask-grain" aria-hidden="true" />
        <span className="ask-face" key={state === 'speaking' ? 'idle' : state}>
          <MicIcon size={30} stroke={2.5} className="ask-mic" />
          {state === 'listening' ? (
            <span className="ask-label">Listening</span>
          ) : state === 'thinking' ? (
            <span className="ask-label">
              Hmm<span className="ask-dots" aria-hidden="true">
                <span>.</span>
                <span>.</span>
                <span>.</span>
              </span>
            </span>
          ) : (
            <span className="ask-label">{label}</span>
          )}
        </span>
        {tacticDot && <span className="ask-dot" aria-hidden="true" />}
      </button>
    </div>
  );
}
