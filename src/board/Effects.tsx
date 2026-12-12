// Calm magic: the capture ripple with wood dust, and the brass sparkle for secret moves and checkmate.
// Small, quick and quiet: no confetti, no characters, nothing flashing. Transform and opacity only.
import { useEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { mulberry32 } from '../chess/rng';

export interface EffectRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A thin cream ring that spreads over the board from the base of a captured piece, gone within ~450 ms.
 *  (x, y) is the base point; drawn under the pieces. */
export function CaptureRipple({ x, y, S }: { x: number; y: number; S: number }) {
  const d = 1.15 * S;
  return (
    <div className="fx-ripple" aria-hidden="true" style={{ left: x - d / 2, top: y - d / 2, width: d, height: d }}>
      <div className="fx-ripple-ring" />
      <div className="fx-ripple-ring fx-ripple-ring-late" />
    </div>
  );
}

const MOTE_COLOURS = ['#E7CFA4', '#D2AE7C', '#B98656', '#9A6B44', '#F1DDB8'];

/** A few tiny warm wood-coloured motes drifting outward and settling (over the pieces). */
export function DustMotes({ x, y, S, seed }: { x: number; y: number; S: number; seed: number }) {
  const motes = useMemo(() => {
    const rng = mulberry32(seed);
    const n = 9;
    return Array.from({ length: n }, (_, i) => {
      const angle = (i / n) * Math.PI * 2 + (rng() - 0.5) * 0.6;
      const reach = (0.3 + rng() * 0.24) * S;
      const size = 2.2 + rng() * 2.8;
      return {
        dx: Math.cos(angle) * reach,
        // the dust spreads low over the board and lifts a little before it settles
        dy: Math.sin(angle) * reach * 0.34 - (0.05 + rng() * 0.12) * S,
        size,
        delay: Math.round(rng() * 70),
        duration: Math.round(360 + rng() * 120),
        colour: MOTE_COLOURS[Math.floor(rng() * MOTE_COLOURS.length)],
      };
    });
  }, [S, seed]);
  return (
    <div className="fx-motes" aria-hidden="true" style={{ left: x, top: y }}>
      {motes.map((m, i) => (
        <span
          key={i}
          className="fx-mote"
          style={
            {
              width: m.size,
              height: m.size,
              marginLeft: -m.size / 2,
              marginTop: -m.size / 2,
              background: m.colour,
              animationDelay: `${m.delay}ms`,
              animationDuration: `${m.duration}ms`,
              '--dx': `${m.dx.toFixed(1)}px`,
              '--dy': `${m.dy.toFixed(1)}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

// a four-point glint with soft concave sides
const GLINT = 'M0,-10 C1.1,-2.4 2.4,-1.1 10,0 C2.4,1.1 1.1,2.4 0,10 C-1.1,2.4 -2.4,1.1 -10,0 C-2.4,-1.1 -1.1,-2.4 0,-10 Z';

export interface SparkleProps {
  /** where to sparkle, in the parent's pixels: a square or any rect (the badge, the board) */
  rect: EffectRect;
  /** same seed, same glints */
  seed?: number;
  /** number of glints (a handful) */
  count?: number;
  /** after the last glint has faded (~900 ms) */
  onDone?(): void;
}

/** A short, tasteful brass sparkle: a handful of four-point glints that twinkle and fade in ~900 ms. */
export function Sparkle({ rect, seed = 1, count = 7, onDone }: SparkleProps) {
  const done = useRef(onDone);
  done.current = onDone;
  const glints = useMemo(() => {
    const rng = mulberry32(seed * 7919 + 17);
    const side = Math.min(rect.width, rect.height);
    const out = [];
    for (let i = 0; i < count; i++) {
      // spread around the rect's edge, a little outside it, with one or two inside
      const t = (i + rng() * 0.8) / count;
      const inside = i % 3 === 2;
      const angle = t * Math.PI * 2 - Math.PI / 2;
      const rx = rect.width / 2 + (inside ? -rect.width * 0.25 : side * 0.06);
      const ry = rect.height / 2 + (inside ? -rect.height * 0.25 : side * 0.06);
      out.push({
        x: rect.width / 2 + Math.cos(angle) * rx * (0.82 + rng() * 0.25),
        y: rect.height / 2 + Math.sin(angle) * ry * (0.82 + rng() * 0.25),
        size: Math.max(9, Math.min(24, side * (0.13 + rng() * 0.12))),
        delay: Math.round(i * 55 + rng() * 60),
        duration: Math.round(440 + rng() * 120),
        rot: Math.round(rng() * 40 - 20),
      });
    }
    return out;
  }, [rect.width, rect.height, seed, count]);
  useEffect(() => {
    const longest = Math.max(...glints.map((g) => g.delay + g.duration));
    const t = setTimeout(() => done.current?.(), longest + 20);
    return () => clearTimeout(t);
  }, [glints]);
  return (
    <div className="fx-sparkle" aria-hidden="true" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}>
      <div className="fx-bloom" />
      {glints.map((g, i) => (
        <svg
          key={i}
          className="fx-glint"
          viewBox="-10 -10 20 20"
          style={
            {
              left: g.x - g.size / 2,
              top: g.y - g.size / 2,
              width: g.size,
              height: g.size,
              animationDelay: `${g.delay}ms`,
              animationDuration: `${g.duration}ms`,
              '--rot': `${g.rot}deg`,
            } as CSSProperties
          }
        >
          <defs>
            <radialGradient id={`glint-${seed}-${i}`}>
              <stop offset="0" stopColor="#FFF8E4" />
              <stop offset="0.45" stopColor="#F2D58E" />
              <stop offset="1" stopColor="#C9A24B" />
            </radialGradient>
          </defs>
          <path d={GLINT} fill={`url(#glint-${seed}-${i})`} />
        </svg>
      ))}
    </div>
  );
}
