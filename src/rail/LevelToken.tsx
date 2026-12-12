// The opponent's token: a turned wooden disc with sunk walnut pips (1 to 5).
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
  const pips = OPPONENTS[level].pips;
  const pip = Math.round(size * ((pips >= 6 ? 9.2 : 11) / 56));
  const step = size * 0.205;
  return (
    <span className="token" aria-hidden="true" style={{ width: size, height: size }}>
      <span className="token-grain" />
      {!plain &&
        pipOffsets(pips).map(([dx, dy], i) => (
          <span
            key={i}
            className="token-pip"
            style={{ width: pip, height: pip, left: size / 2 + dx * step - pip / 2, top: size / 2 + dy * step - pip / 2 }}
          />
        ))}
    </span>
  );
}
