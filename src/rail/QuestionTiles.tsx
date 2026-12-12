// The question tiles (DESIGN.md 3.5, 3.7, 7.2): four maple tiles, a line icon above a two-line label.
// They rise 12 px and fade in over 220 ms, 40 ms apart. Grown-Up Mode adds an "Ask anything" field;
// Kid Mode never shows a text field, so no keyboard ever opens for him.
import { useState } from 'react';
import type { ComponentType, CSSProperties } from 'react';
import { BulbIcon, LookIcon, PathIcon, SendIcon, ShieldTickIcon, TargetIcon } from '../ui/icons';
import type { IconProps } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import { tileGrid } from './railLogic';
import type { TileIcon, TileId, TileSpec } from './railLogic';

export interface QuestionTilesProps {
  tiles: readonly TileSpec[];
  /** landscape: 2 x 2. Portrait: one row */
  arrangement: 'grid' | 'row';
  width: number;
  /** portrait: the height the row may use (60 to 92) */
  room?: number;
  onTile(id: TileId): void;
  /** Grown-Up Mode: the typed question */
  onAsk?(text: string): void;
  /** false leaves the "Ask anything" field out (a short portrait card) */
  showField?: boolean;
  exiting?: boolean;
}

const ICONS: Record<TileIcon, ComponentType<IconProps>> = {
  'shield-tick': ShieldTickIcon,
  bulb: BulbIcon,
  path: PathIcon,
  target: TargetIcon,
  look: LookIcon,
};

export function QuestionTiles({ tiles, arrangement, width, room, onTile, onAsk, showField = true, exiting }: QuestionTilesProps) {
  const g = tileGrid(arrangement, width, room, tiles.length);
  const iconSize = g.tileHeight >= 80 ? 30 : g.tileHeight >= 68 ? 26 : 22;
  const heroFirst = arrangement === 'grid' && tiles.length === 3;
  const style = {
    gridTemplateColumns: `repeat(${g.columns}, ${g.tileWidth}px)`,
    gridAutoRows: arrangement === 'grid' ? `${g.tileHeight}px` : undefined,
    gap: g.gap,
  } as CSSProperties;
  return (
    <div className={`tiles-block${exiting ? ' exiting' : ''}`}>
      <div className={`tiles ${arrangement}`} style={style}>
        {tiles.map((t, i) => {
          const Icon = ICONS[t.icon];
          const isHero = heroFirst && i === 0;
          return (
            <Pressable
              key={t.id}
              className={`tile${isHero ? ' tile-hero' : ''}`}
              kid
              testId={`tile-${t.id}`}
              disabled={t.disabled}
              style={{ animationDelay: `${i * 40}ms` } as CSSProperties}
              onPress={() => onTile(t.id)}
            >
              <span className="tile-grain" aria-hidden="true" />
              <Icon size={iconSize} stroke={2.1} />
              <span className="tile-label">{t.label}</span>
            </Pressable>
          );
        })}
      </div>
      {onAsk && showField && <AskAnything onAsk={onAsk} delay={tiles.length * 40} />}
    </div>
  );
}

/** Grown-Up Mode: "Ask anything". Typed text goes through the same intent parser as the voice. */
function AskAnything({ onAsk, delay }: { onAsk(text: string): void; delay: number }) {
  const [text, setText] = useState('');
  const send = () => {
    const t = text.trim();
    if (!t) return;
    onAsk(t);
    setText('');
  };
  return (
    <form
      className="ask-anything"
      style={{ animationDelay: `${delay}ms` }}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <input
        className="ask-input"
        data-testid="ask-text"
        type="text"
        value={text}
        placeholder="Ask Ollie anything..."
        aria-label="Ask Ollie anything"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
        onChange={(e) => setText(e.target.value)}
      />
      <Pressable className="ask-send" aria-label="Ask" disabled={!text.trim()} onPress={send}>
        <SendIcon size={22} stroke={2.2} />
      </Pressable>
    </form>
  );
}
