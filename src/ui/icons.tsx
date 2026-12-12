// Line icons (DESIGN.md 3.5): single-weight drawings in ink with round ends. No emoji.
// Drawn in a 24-unit box; `stroke` is given in CSS pixels so every size keeps the weight the spec names
// (tiles 2.1 at 34, shelf 2.3 at 28).
import type { ReactNode } from 'react';

export interface IconProps {
  /** CSS pixels */
  size?: number;
  /** stroke width in CSS pixels */
  stroke?: number;
  className?: string;
}

function Icon({ size = 28, stroke = 2.3, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={(stroke * 24) / size}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const SHIELD = 'M12 3.2 L18.6 5.7 V11.2 C18.6 15.3 15.9 18.6 12 20.6 C8.1 18.6 5.4 15.3 5.4 11.2 V5.7 Z';

/** the Ask Ollie microphone */
export function MicIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="9" y="2.8" width="6" height="11.4" rx="3" />
      <path d="M5.9 11.1 a6.1 6.1 0 0 0 12.2 0" />
      <path d="M12 17.3 V20.8" />
      <path d="M9.4 20.8 H14.6" />
    </Icon>
  );
}

/** "Is my piece safe?": a shield with a tick */
export function ShieldTickIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d={SHIELD} />
      <path d="M8.9 11.7 L11.2 14 L15.3 9.5" />
    </Icon>
  );
}

/** Practice: a plain shield */
export function ShieldIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d={SHIELD} />
    </Icon>
  );
}

/** "Give me a hint" (and "Best move?"): a bulb */
export function BulbIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M8.9 15.4 C8.9 13.7 6.6 12.4 6.6 9.3 A5.4 5.4 0 0 1 17.4 9.3 C17.4 12.4 15.1 13.7 15.1 15.4 Z" />
      <path d="M9.3 18.1 H14.7" />
      <path d="M10.4 20.7 H13.6" />
    </Icon>
  );
}

/** "Why did ... go there?": a curved path from a dot to an arrowhead */
export function PathIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="5.9" cy="18.2" r="1.5" fill="currentColor" stroke="none" />
      <path d="M7.2 16.6 C8.6 11.6 11.9 8.3 17.6 7.6" />
      <path d="M14.4 4.9 L17.9 7.6 L15.1 11" />
    </Icon>
  );
}

/** "What can I take?" (and "What is the threat?"): a target */
export function TargetIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="12" cy="12" r="6.4" />
      <circle cx="12" cy="12" r="2.4" />
      <path d="M12 2.6 V5.4 M12 18.6 V21.4 M2.6 12 H5.4 M18.6 12 H21.4" />
    </Icon>
  );
}

/** "Explain the position": a looking glass */
export function LookIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="10.6" cy="10.6" r="5.6" />
      <path d="M14.8 14.8 L19.6 19.6" />
    </Icon>
  );
}

/** Take back: an arrow that turns back on itself */
export function TakeBackIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M9.4 5.6 L5.4 9.6 L9.4 13.6" />
      <path d="M5.8 9.6 H14.2 A4.7 4.7 0 0 1 14.2 19 H10.6" />
    </Icon>
  );
}

/** New game: a 2 x 2 checker, two cells filled */
export function CheckerIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="4.2" y="4.2" width="6.6" height="6.6" rx="1.6" fill="currentColor" />
      <rect x="13.2" y="4.2" width="6.6" height="6.6" rx="1.6" />
      <rect x="4.2" y="13.2" width="6.6" height="6.6" rx="1.6" />
      <rect x="13.2" y="13.2" width="6.6" height="6.6" rx="1.6" fill="currentColor" />
    </Icon>
  );
}

export function CloseIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M7 7 L17 17 M17 7 L7 17" />
    </Icon>
  );
}

/** "Play sample" */
export function PlayIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M9 6.6 L17.4 12 L9 17.4 Z" />
    </Icon>
  );
}

/** a small upward arrow for "Ask anything" */
export function SendIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 18.5 V6" />
      <path d="M7 10.8 L12 5.8 L17 10.8" />
    </Icon>
  );
}

/** Speaker on: Ollie's voice toggle */
export function SpeakerOnIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4.5 9.5 H8 L12.5 5.8 V18.2 L8 14.5 H4.5 Z" />
      <path d="M15.8 9.2 A4.2 4.2 0 0 1 15.8 14.8" />
      <path d="M18.4 6.8 A7.4 7.4 0 0 1 18.4 17.2" />
    </Icon>
  );
}

/** Speaker off (muted): Ollie's voice toggle */
export function SpeakerOffIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4.5 9.5 H8 L12.5 5.8 V18.2 L8 14.5 H4.5 Z" />
      <path d="M15.6 9.4 L20.2 14.6 M20.2 9.4 L15.6 14.6" />
    </Icon>
  );
}

/** Settings sliders icon for the top-right Settings button */
export function SettingsIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4 7 H9 M13 7 H20" />
      <circle cx="11" cy="7" r="2.1" />
      <path d="M4 12 H15 M19 12 H20" />
      <circle cx="17" cy="12" r="2.1" />
      <path d="M4 17 H7 M11 17 H20" />
      <circle cx="9" cy="17" r="2.1" />
    </Icon>
  );
}
