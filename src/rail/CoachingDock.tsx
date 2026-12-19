// Always-visible, color-coded coaching controls: one unmistakable hero button ("What do I do now?"),
// distinct secondary buttons ("Explain Black's move", "Is my piece safe?"), and a voice "Ask Ollie" button.
import type { ComponentType, ReactNode } from 'react';
import { BulbIcon, LookIcon, MicIcon, PathIcon, ShieldTickIcon, TargetIcon } from '../ui/icons';
import type { IconProps } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import type { TileIcon, TileId, TileSpec } from './railLogic';

export interface CoachingDockProps {
  children?: ReactNode;
  tiles: readonly TileSpec[];
  layout: 'landscape' | 'portrait';
  compact?: boolean;
  /** shorter landscape viewports (e.g. iPad Safari with URL/tab bar) tighten heights so nothing ever overflows */
  tight?: boolean;
  thinking?: boolean;
  listening?: boolean;
  /** a friend is to move: the questions wait for the side Ollie helps */
  resting?: boolean;
  onTile(id: TileId): void;
  onVoiceTap(): void;
}

const ICONS: Record<TileIcon, ComponentType<IconProps>> = {
  'shield-tick': ShieldTickIcon,
  bulb: BulbIcon,
  path: PathIcon,
  target: TargetIcon,
  look: LookIcon,
};

function toneFor(id: TileId): string {
  switch (id) {
    case 'hint':
    case 'best':
      return 'tone-primary';
    case 'why':
      return 'tone-explain';
    case 'safe':
    case 'threat':
      return 'tone-safe';
    default:
      return 'tone-position';
  }
}

export function CoachingDock({
  children,
  tiles,
  layout,
  compact = false,
  tight = false,
  thinking = false,
  listening = false,
  resting = false,
  onTile,
  onVoiceTap,
}: CoachingDockProps) {
  const heroFirst = layout === 'landscape' && tiles.length === 3;
  const voiceLabel = listening ? 'Listening… tap to stop' : thinking ? 'Ollie is thinking…' : 'Ask Ollie';

  return (
    <div className={`dock ${layout}${compact ? ' compact' : ''}${tight ? ' tight' : ''}`} data-testid="coaching-dock">
      <div className={`dock-grid ${layout}${tiles.length === 4 ? ' four' : ' three'}`}>
        {tiles.map((t, i) => {
          const Icon = ICONS[t.icon];
          const isHero = (heroFirst && i === 0) || (layout === 'portrait' && i === 0);
          return (
            <Pressable
              key={t.id}
              className={`dock-btn ${toneFor(t.id)}${isHero ? ' hero' : ''}`}
              kid
              testId={`tile-${t.id}`}
              disabled={t.disabled || resting}
              onPress={() => onTile(t.id)}
            >
              <span className="pill-grain" aria-hidden="true" />
              <Icon size={isHero ? 21 : 18} stroke={2.25} />
              <span className="dock-label">{t.label}</span>
            </Pressable>
          );
        })}
      </div>
      <div className="dock-actions">
        <Pressable
          className={`dock-voice${listening ? ' listening' : ''}`}
          testId="ask-voice"
          aria-pressed={listening}
          disabled={resting}
          aria-label={listening ? 'Stop listening' : 'Ask Ollie by voice'}
          onPress={onVoiceTap}
        >
          <span className="pill-grain" aria-hidden="true" />
          <MicIcon size={19} stroke={2.2} />
          <span className="dock-voice-label">{voiceLabel}</span>
        </Pressable>
        {children}
      </div>
    </div>
  );
}
