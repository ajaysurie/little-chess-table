// The whisper bar (DESIGN.md 8.6), Grown-Up Mode only: a 7 px walnut strip 13 px left of the frame, as
// tall as the squares, with a maple fill rising from the bottom to show the player's share. It moves
// on a slow spring (about 900 ms) and only when a deep search finishes. No number at rest; a tap shows
// the score in pawns ("+0.3") in a small tag for 2 seconds.
import { useEffect, useState } from 'react';
import type { Rect } from '../layout/computeLayout';

export interface WhisperBarProps {
  rect: Rect;
  /** the player's share, 0 to 1: (W + D / 2) / 1000 from the deep search */
  share: number;
  /** the score tag, e.g. "+0.3" (see scoreText) */
  score: string;
}

const HIT = 32;
/** the hit area reaches left, toward the captured column, and stops 4 px right of the strip (2 px short of the frame) */
const RIGHT_PAD = 4;
const TAG_MS = 2000;

export function WhisperBar({ rect, share, score }: WhisperBarProps) {
  const [tag, setTag] = useState(0);
  useEffect(() => {
    if (!tag) return;
    const t = setTimeout(() => setTag(0), TAG_MS);
    return () => clearTimeout(t);
  }, [tag]);
  const s = Math.max(0, Math.min(1, share));
  const hit = Math.min(HIT, rect.x + rect.width + RIGHT_PAD);
  const tagTop = rect.height * (1 - s);
  return (
    <div
      className="whisper"
      data-testid="whisper-bar"
      role="button"
      tabIndex={0}
      aria-label={`Score ${score}`}
      style={{ left: rect.x + rect.width + RIGHT_PAD - hit, top: rect.y, width: hit, height: rect.height }}
      onClick={() => setTag((n) => n + 1)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') setTag((n) => n + 1);
      }}
    >
      <span className="whisper-track" style={{ left: hit - RIGHT_PAD - rect.width, width: rect.width }}>
        <span className="whisper-fill" style={{ transform: `scaleY(${s})` }} />
      </span>
      {tag > 0 && (
        <span key={tag} className="whisper-tag" style={{ top: Math.max(0, Math.min(rect.height - 26, tagTop - 13)), ...(rect.x < 70 && { left: hit, right: 'auto' }) }}>
          {score}
        </span>
      )}
    </div>
  );
}
