// Always-visible, color-coded coaching controls: one unmistakable hero button ("What do I do now?"),
// distinct secondary buttons ("Explain Black's move", "Is my piece safe?"), and a clean inline chat bar.
import { useState } from 'react';
import type { ComponentType } from 'react';
import { BulbIcon, LookIcon, MicIcon, PathIcon, SendIcon, ShieldTickIcon, TargetIcon } from '../ui/icons';
import type { IconProps } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import type { TileIcon, TileId, TileSpec } from './railLogic';

export interface CoachingDockProps {
  tiles: readonly TileSpec[];
  layout: 'landscape' | 'portrait';
  compact?: boolean;
  thinking?: boolean;
  listening?: boolean;
  micReady?: boolean;
  onTile(id: TileId): void;
  onAsk(text: string): void;
  onHoldStart?(): void;
  onHoldEnd?(): void;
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
  tiles,
  layout,
  compact = false,
  thinking = false,
  listening = false,
  micReady = false,
  onTile,
  onAsk,
  onHoldStart,
  onHoldEnd,
}: CoachingDockProps) {
  const [text, setText] = useState('');
  const heroFirst = layout === 'landscape' && tiles.length === 3;
  const send = () => {
    const t = text.trim();
    if (!t) return;
    onAsk(t);
    setText('');
  };

  return (
    <div className={`dock ${layout}${compact ? ' compact' : ''}`} data-testid="coaching-dock">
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
              disabled={t.disabled}
              onPress={() => onTile(t.id)}
            >
              <span className="pill-grain" aria-hidden="true" />
              <Icon size={isHero ? 22 : 19} stroke={2.25} />
              <span className="dock-label">{t.label}</span>
            </Pressable>
          );
        })}
      </div>
      <form
        className="dock-chat"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          className="dock-input"
          data-testid="ask-text"
          type="text"
          value={text}
          placeholder={listening ? 'Listening...' : thinking ? 'Ollie is thinking...' : 'Ask Ollie anything...'}
          aria-label="Ask Ollie anything"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
        />
        {micReady && onHoldStart && onHoldEnd && (
          <button
            type="button"
            className={`dock-mic press${listening ? ' listening' : ''}`}
            data-testid="ask-mic"
            aria-label="Hold to talk to Ollie"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              onHoldStart();
            }}
            onPointerUp={onHoldEnd}
            onPointerCancel={onHoldEnd}
          >
            <MicIcon size={18} stroke={2.2} />
          </button>
        )}
        <Pressable className="dock-send" testId="ask-send" aria-label="Ask Ollie" disabled={!text.trim()} onPress={send}>
          <SendIcon size={18} stroke={2.3} />
        </Pressable>
      </form>
    </div>
  );
}
