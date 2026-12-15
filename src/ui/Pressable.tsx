// A wooden control that feels pressed (DESIGN.md 3.5): on touch it sinks 2px and its outer shadow
// halves in 80 ms, and on release it springs back with a small, soft overshoot. Every press asks for
// the `press` sound. Disabled is 28% with no pointer events. Kid controls carry `data-kid-target`.
import { useState } from 'react';
import type { ButtonHTMLAttributes, PointerEvent as ReactPointerEvent, Ref } from 'react';
import { useUiSound } from './sound';

export interface PressableProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'type'> {
  /** activation: a tap, a click, or Enter / Space */
  onPress?(): void;
  /** a control the child uses: at least 60 x 60, marked `data-kid-target` */
  kid?: boolean;
  testId?: string;
  /** ask for the `press` sound on touch (default true) */
  sound?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Pressable({ onPress, kid, testId, sound = true, className, disabled, children, ref, onPointerDown, ...rest }: PressableProps) {
  const play = useUiSound();
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  return (
    <button
      {...rest}
      ref={ref}
      type="button"
      className={className ? `press ${className}` : 'press'}
      disabled={disabled}
      data-pressed={pressed ? '' : undefined}
      data-kid-target={kid ? '' : undefined}
      data-testid={testId}
      onPointerDown={(e: ReactPointerEvent<HTMLButtonElement>) => {
        onPointerDown?.(e);
        if (disabled || e.button !== 0 || !e.isPrimary) return;
        setPressed(true);
        if (sound) play('press');
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onClick={() => {
        if (!disabled) onPress?.();
      }}
    >
      {children}
    </button>
  );
}
