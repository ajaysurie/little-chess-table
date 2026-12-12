// Secret moves (DESIGN.md 3.5, 3.7, 8.3). The badge rises in the quiet zone (in portrait, over the
// middle of the top strip) with a gentle brass glint around its medallion. It stays 6 s or until the
// next move, then the words fade and the medallion floats down into the Secrets button, which glints
// once. Tap the badge for the demo. The face-down medallion has no name and no words; a tap starts
// that tactic's hint ladder.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Sparkle } from '../board/Effects';
import { motionPrefs } from '../board/motion';
import type { Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { Medallion, MedallionBack } from '../ui/Medallion';
import { Pressable } from '../ui/Pressable';

export interface SecretBadgeProps {
  /** where the badge sits (in the table's coordinates) */
  rect: Rect;
  /** "Castling", "En passant", "Fork"... */
  title: string;
  /** the small word above the title (default "Secret move") */
  kicker?: string;
  /** tuck now, without waiting (the next move was made) */
  tuck?: boolean;
  /** how long the badge stays before it tucks by itself (6 s) */
  holdMs?: number;
  /** the Secrets button's centre and diameter, in the table's coordinates */
  target: { x: number; y: number; size: number };
  /** tap: the demo */
  onTap(): void;
  /** the medallion has reached the Secrets button */
  onTucked(): void;
}

const PAD = 8;

export function SecretBadge({ rect, title, kicker = 'Secret move', tuck, holdMs = 6000, target, onTap, onTucked }: SecretBadgeProps) {
  const [tucking, setTucking] = useState(false);
  const medal = Math.min(72, rect.height - 2 * PAD);
  const flyer = useRef<HTMLSpanElement>(null);
  const done = useRef(onTucked);
  done.current = onTucked;

  useEffect(() => {
    if (tucking) return;
    if (tuck) {
      setTucking(true);
      return;
    }
    const t = setTimeout(() => setTucking(true), holdMs);
    return () => clearTimeout(t);
  }, [tuck, tucking, holdMs]);

  useLayoutEffect(() => {
    if (!tucking) return;
    const el = flyer.current;
    if (!el || motionPrefs.fast) {
      done.current();
      return;
    }
    if (motionPrefs.reduced) {
      const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
      a.onfinish = () => done.current();
      return () => a.cancel();
    }
    // the medallion's centre now, and the path down (or across) into the Secrets button
    const cx = rect.x + PAD + medal / 2;
    const cy = rect.y + (rect.height - medal) / 2 + medal / 2;
    const dx = target.x - cx;
    const dy = target.y - cy;
    const end = (target.size * 0.76) / medal;
    const lift = Math.min(36, Math.abs(dx) * 0.25 + 10);
    const a = el.animate(
      [
        { transform: 'translate(0px, 0px) scale(1)', opacity: 1, offset: 0 },
        { transform: 'translate(0px, -6px) scale(1.06)', opacity: 1, offset: 0.16 },
        { transform: `translate(${dx * 0.42}px, ${dy * 0.38 - lift}px) scale(${(1 + end) / 2})`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) scale(${end})`, opacity: 1, offset: 0.92 },
        { transform: `translate(${dx}px, ${dy}px) scale(${end * 0.96})`, opacity: 0, offset: 1 },
      ],
      { duration: 860, easing: 'cubic-bezier(0.45, 0, 0.3, 1)', fill: 'forwards' },
    );
    a.onfinish = () => done.current();
    return () => a.cancel();
  }, [tucking, rect.x, rect.y, rect.height, medal, target.x, target.y, target.size]);

  const sparkle = { x: PAD - 14, y: (rect.height - medal) / 2 - 14, width: medal + 28, height: medal + 28 };
  return (
    <div className={tucking ? 'badge-wrap tucking' : 'badge-wrap'} style={rectStyle(rect)}>
      <Pressable
        className="badge"
        kid
        testId="badge"
        aria-label={`${kicker}: ${title}`}
        disabled={tucking}
        style={{ height: rect.height, borderRadius: rect.height / 2, paddingLeft: PAD * 2 + medal }}
        onPress={onTap}
      >
        <span className="badge-grain" aria-hidden="true" />
        <span className="badge-text">
          <span className="badge-kicker">{kicker}</span>
          <span className="badge-title">{title}</span>
        </span>
      </Pressable>
      <span className="badge-medal" ref={flyer} style={{ left: PAD, top: (rect.height - medal) / 2, width: medal, height: medal }} aria-hidden="true">
        <Medallion size={medal} />
        <span className="medallion-sheen arrive" />
      </span>
      {!tucking && !motionPrefs.reduced && <Sparkle rect={sparkle} seed={title.length * 7 + 1} count={7} />}
    </div>
  );
}

/** A tactic is there to be found (8.3): a medallion lying face down. No name, no words. */
export function FaceDownMedallion({ onTap, size = 72 }: { onTap(): void; size?: number }) {
  const style: CSSProperties = { width: size + 16, height: size + 16 };
  return (
    <div className="face-down">
      <Pressable className="face-down-button" kid testId="face-down" aria-label="A secret is hiding" style={style} onPress={onTap}>
        <span className="face-down-hollow" aria-hidden="true" />
        <span className="face-down-coin" aria-hidden="true">
          <MedallionBack size={size} />
        </span>
      </Pressable>
    </div>
  );
}
