// Settings button in the top-right corner: a turned wooden disc with a carved sliders icon and brass ring.
// A single tap opens or closes Settings (no hidden 2-second hold). A small brass dot appears when the mic is blocked.
import type { Rect } from '../layout/computeLayout';
import { CloseIcon, SettingsIcon } from '../ui/icons';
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
  /** kept optional for backwards compatibility */
  holdMs?: number;
}

export function Knob({ rect, hitRect, open, blockedDot, onOpen, onClose }: KnobProps) {
  const play = useUiSound();
  const toggle = () => {
    play('press');
    if (open) onClose();
    else onOpen();
  };
  return (
    <button
      type="button"
      className={`knob${open ? ' open' : ''}`}
      data-testid="knob"
      aria-label={open ? 'Close settings' : 'Settings'}
      aria-expanded={open}
      title={open ? 'Close settings' : 'Settings'}
      style={{ left: hitRect.x, top: hitRect.y, width: hitRect.width, height: hitRect.height }}
      onClick={toggle}
    >
      <span className="knob-disc" style={{ width: rect.width, height: rect.height }}>
        <span className="token-grain" />
        <span className="knob-glyph" aria-hidden="true">
          {open ? <CloseIcon size={16} stroke={2.4} /> : <SettingsIcon size={18} stroke={2.1} />}
        </span>
      </span>
      {blockedDot && <span className="knob-dot" />}
    </button>
  );
}
