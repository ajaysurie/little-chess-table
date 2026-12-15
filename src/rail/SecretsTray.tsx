// The Secrets tray (DESIGN.md 8.3): a wooden panel over the rail with six round hollows. A found
// secret shows its medallion and name; one not yet found is an empty hollow with an inner shadow: no
// name, no lock, no question mark. Tap a medallion and the board replays that secret. No counts, dates
// or percentages. Closing the tray returns to the live game.
import type { CSSProperties } from 'react';
import type { SecretKind, StampKind } from '../chess/types';
import type { Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { CloseIcon } from '../ui/icons';
import { Medallion } from '../ui/Medallion';
import { Pressable } from '../ui/Pressable';

export interface TraySecret {
  kind: SecretKind;
  /** "Castling", "En passant"... */
  title: string;
  found: boolean;
}

export interface TrayStamp {
  kind: StampKind;
  title: string;
  gloss: string;
  found: boolean;
}

/** The six secrets in tray order, with their names (the same titles the badge uses). */
export const TRAY_ORDER: readonly { kind: SecretKind; title: string }[] = [
  { kind: 'castling', title: 'Castling' },
  { kind: 'enPassant', title: 'En passant' },
  { kind: 'promotion', title: 'Promotion' },
  { kind: 'fork', title: 'Fork' },
  { kind: 'pin', title: 'Pin' },
  { kind: 'discoveredCheck', title: 'Discovered check' },
];

export interface SecretsTrayProps {
  /** the rail (landscape) or the card (portrait) */
  rect: Rect;
  /** landscape: two columns of three. Portrait: one row of six */
  arrangement: 'grid' | 'row';
  secrets: readonly TraySecret[];
  stamps?: readonly TrayStamp[];
  onReplay(kind: SecretKind): void;
  onClose(): void;
  exiting?: boolean;
}

export function SecretsTray({ rect, arrangement, secrets, stamps, onReplay, onClose, exiting }: SecretsTrayProps) {
  const row = arrangement === 'row';
  const columns = row ? (rect.width < 540 ? 3 : 6) : 2;
  const cell = Math.floor((rect.width - 38 - (columns - 1) * 12) / columns);
  const medal = Math.min(row ? 64 : 82, cell - (row ? 12 : 28));
  const grid: CSSProperties = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };
  const close = (
    <Pressable className="wood-round tray-close" kid testId="tray-close" aria-label="Close" onPress={onClose}>
      <span className="round-grain" aria-hidden="true" />
      <CloseIcon size={26} stroke={2.4} />
    </Pressable>
  );
  return (
    <div className={`tray ${arrangement}${exiting ? ' exiting' : ''}`} data-testid="secrets-tray" style={rectStyle(rect)} role="dialog" aria-label="Chess notebook">
      <span className="tray-grain" aria-hidden="true" />
      <div className="tray-head">
        <h2 className="tray-title">Chess notebook</h2>
        {row && close}
      </div>
      <div className="tray-scroll">
        {stamps && stamps.length > 0 && (
          <div className="tray-section">
            <h3 className="tray-subtitle">Chess stamps</h3>
            <div className="tray-stamps" data-testid="tray-stamps">
              {stamps.map((st) => (
                <span
                  key={st.kind}
                  className={`stamp-pill${st.found ? ' found' : ''}`}
                  data-testid={st.found ? `stamp-${st.kind}` : 'stamp-empty'}
                  title={st.gloss}
                >
                  {st.title}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="tray-section">
          <h3 className="tray-subtitle">Secret moves</h3>
          <div className="tray-hollows" style={grid}>
            {secrets.map((s) =>
              s.found ? (
                <Pressable
                  key={s.kind}
                  className="tray-cell found"
                  kid
                  testId={`tray-${s.kind}`}
                  aria-label={`${s.title}: show me`}
                  onPress={() => onReplay(s.kind)}
                >
                  <span className="tray-hollow" style={{ width: medal + 12, height: medal + 12 }}>
                    <Medallion size={medal} />
                  </span>
                  <span className="tray-name">{s.title}</span>
                </Pressable>
              ) : (
                <div key={s.kind} className="tray-cell" data-testid="tray-empty">
                  <span className="tray-hollow empty" style={{ width: medal + 12, height: medal + 12 }} />
                  <span className="tray-name" aria-hidden="true">
                    {'\u00a0'}
                  </span>
                </div>
              ),
            )}
          </div>
        </div>
      </div>
      {!row && <div className="tray-foot">{close}</div>}
    </div>
  );
}
