// The opponent's token (DESIGN.md 3.5, 8.2): a turned wooden disc with sunk walnut pips laid out like
// a domino, and for level 5 the owl's face inside a brass ring (Wise Owl is Ollie sitting down to play).
import { OWL_SOURCES, owlFaceBackground, useArtwork } from '../ui/artwork';
import { OPPONENTS, pipOffsets } from './railLogic';
import type { Level } from './railLogic';

export interface LevelTokenProps {
  level: Level;
  /** disc diameter (56 in the opponent row) */
  size?: number;
  /** practice shows a plain token with no pips */
  plain?: boolean;
}

export function LevelToken({ level, size = 56, plain }: LevelTokenProps) {
  const owl = useArtwork(OWL_SOURCES);
  if (level === 5 && !plain) {
    const face = owl.src ? owlFaceBackground(owl.src, size) : null;
    return (
      <span className="token token-owl" aria-hidden="true" style={{ width: size, height: size }}>
        <span className={face ? 'token-face' : 'token-face token-face-fallback'} style={face ?? undefined} />
      </span>
    );
  }
  const pip = Math.round(size * (11 / 56));
  const step = size * 0.205;
  return (
    <span className="token" aria-hidden="true" style={{ width: size, height: size }}>
      <span className="token-grain" />
      {!plain &&
        pipOffsets(OPPONENTS[level].pips).map(([dx, dy], i) => (
          <span
            key={i}
            className="token-pip"
            style={{ width: pip, height: pip, left: size / 2 + dx * step - pip / 2, top: size / 2 + dy * step - pip / 2 }}
          />
        ))}
    </span>
  );
}
