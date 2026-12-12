// The discovery medallion (DESIGN.md 3.8): the round wooden face with the brass star and crown, cut
// out of its cream photo with a circle. If the artwork fails it becomes a plain brass disc.
import type { CSSProperties } from 'react';
import { MEDALLION_SOURCES, medallionBackground, useArtwork } from './artwork';

export function Medallion({ size, className, style }: { size: number; className?: string; style?: CSSProperties }) {
  const art = useArtwork(MEDALLION_SOURCES);
  const face = art.src ? medallionBackground(art.src, size) : null;
  return (
    <span
      className={`medallion${face ? '' : ' medallion-fallback'}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      style={{ width: size, height: size, ...face, ...style }}
    />
  );
}

/** The back of a medallion lying face down: turned wood with a rim, no star, no words (8.3). */
export function MedallionBack({ size }: { size: number }) {
  return <span className="medallion-back" aria-hidden="true" style={{ width: size, height: size }} />;
}
