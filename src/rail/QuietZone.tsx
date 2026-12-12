// The quiet zone (DESIGN.md 2.1, 8.2 to 8.6): nothing at rest in Kid Mode. Everything temporary
// appears here so the board is never covered: the question tiles, the face-down medallion, the
// opponent picker and the ladder offer, a place for the secret badge, and in Grown-Up Mode the opening
// and the moves. Landscape: the column between the opponent row and Ollie's card. Portrait: the card
// body, under the line (see Rail).
import type { RefObject } from 'react';
import { Presence } from '../ui/Presence';
import { MoveList, OpeningName } from './MoveList';
import type { MoveListProps, OpeningNameProps } from './MoveList';
import { LadderOffer, OpponentPicker } from './OpponentPicker';
import { QuestionTiles } from './QuestionTiles';
import type { Level, TileId, TileSpec } from './railLogic';
import { FaceDownMedallion } from './SecretBadge';

export interface BadgeModel {
  /** a new key is a new badge */
  key: string | number;
  title: string;
  /** default "Secret move" */
  kicker?: string;
  /** tuck now: the next move was made */
  tuck?: boolean;
  /** default 6000 */
  holdMs?: number;
  /** the demo */
  onTap(): void;
  /** the medallion reached the Secrets button (the rail glints it); clear the badge here */
  onTucked(): void;
}

export interface QuietModel {
  tiles?: { tiles: readonly TileSpec[]; onTile(id: TileId): void; onAsk?(text: string): void } | null;
  badge?: BadgeModel | null;
  faceDown?: { onTap(): void } | null;
  picker?: { current: Level; onPick(level: Level): void; names?: Partial<Record<Level, string>> } | null;
  ladder?: { current: Level; offered: Level; line?: string | null; onPick(level: Level): void; names?: Partial<Record<Level, string>> } | null;
  /** Grown-Up Mode at rest: the opening and the moves */
  grownup?: { opening?: OpeningNameProps | null; moves?: MoveListProps | null } | null;
}

const GAP = 12;
/** the badge's room at the top of the landscape quiet zone */
export const BADGE_HEIGHT = 88;

export interface QuietZoneProps {
  /** landscape: from under the opponent row down to 12 above the card */
  x: number;
  top: number;
  width: number;
  height: number;
  quiet: QuietModel;
  /** measures the temporary content, which the card must not cover */
  fixedRef: RefObject<HTMLDivElement | null>;
  /** the height left for the Grown-Up opening and moves */
  infoRoom: number;
}

/** The landscape quiet zone: the temporary things on top, the Grown-Up opening and moves below. */
export function QuietZone({ x, top, width, height, quiet, fixedRef, infoRoom }: QuietZoneProps) {
  return (
    <div className="quiet" data-testid="quiet-zone" style={{ left: x, top, width, height: Math.max(0, height) }}>
      <div className="quiet-fixed" ref={fixedRef}>
        {quiet.badge && !quiet.tiles && <div className="badge-space" style={{ height: BADGE_HEIGHT + GAP }} />}
        <QuietItems q={quiet} width={width} arrangement="grid" />
      </div>
      <Presence value={quiet.grownup} exitMs={160}>
        {(info, exiting) => <GrownupInfo info={info} exiting={exiting} columns={2} room={infoRoom} />}
      </Presence>
    </div>
  );
}

/** anything at all for the quiet zone */
export function hasQuiet(q: QuietModel): boolean {
  return hasFixed(q) || !!q.grownup;
}

/** the temporary things, which come before the Grown-Up moves */
export function hasFixed(q: QuietModel): boolean {
  return !!(q.tiles || q.faceDown || q.picker || q.ladder);
}

/** The least height the portrait card body's quiet content needs, and the Grown-Up field's extra. */
export function portraitContent(q: QuietModel): { content: number; field: number } {
  const needs = [q.faceDown ? 88 : 0, q.tiles ? 60 : 0, q.picker ? 82 : 0, q.ladder ? 60 : 0].filter((n) => n > 0);
  // stacked one under the other, 10 apart
  const content = needs.reduce((sum, n) => sum + n, 0) + Math.max(0, needs.length - 1) * 10;
  return { content, field: q.tiles?.onAsk ? 56 : 0 };
}

/** The quiet zone's temporary things, top to bottom. */
export function QuietItems({
  q,
  width,
  arrangement,
  room,
  showField = true,
}: {
  q: QuietModel;
  width: number;
  /** landscape: grid; portrait: row */
  arrangement: 'grid' | 'row';
  room?: number;
  showField?: boolean;
}) {
  const row = arrangement === 'row';
  return (
    <>
      <Presence value={q.faceDown} exitMs={160}>
        {(fd, exiting) => (
          <div className={exiting ? 'quiet-item exiting' : 'quiet-item'}>
            <FaceDownMedallion onTap={fd.onTap} />
          </div>
        )}
      </Presence>
      <Presence value={q.tiles} exitMs={140}>
        {(t, exiting) => (
          <QuestionTiles
            tiles={t.tiles}
            arrangement={arrangement}
            width={width}
            room={room}
            onTile={t.onTile}
            onAsk={t.onAsk}
            showField={showField}
            exiting={exiting}
          />
        )}
      </Presence>
      <Presence value={q.picker} exitMs={140}>
        {(pk, exiting) => (
          <OpponentPicker current={pk.current} onPick={pk.onPick} names={pk.names} width={width} tokenSize={row ? 44 : 52} exiting={exiting} />
        )}
      </Presence>
      <Presence value={q.ladder} exitMs={140}>
        {(ld, exiting) => (
          <LadderOffer
            current={ld.current}
            offered={ld.offered}
            line={row ? null : ld.line}
            names={ld.names}
            onPick={ld.onPick}
            compact={row}
            exiting={exiting}
          />
        )}
      </Presence>
    </>
  );
}

/**
 * The Grown-Up opening and moves. With little room it drops the idea line and puts the variation on the
 * name's line; with almost none it steps aside for the tiles.
 */
export function GrownupInfo({
  info,
  exiting,
  columns,
  room,
  compact,
}: {
  info: NonNullable<QuietModel['grownup']>;
  exiting: boolean;
  columns: number;
  room: number;
  compact?: boolean;
}) {
  if (room < 56) return null;
  const tight = compact || room < 190;
  return (
    <div className={`grownup-info${exiting ? ' exiting' : ''}${tight ? ' compact' : ''}`}>
      {info.opening && <OpeningName {...info.opening} compact={tight} />}
      {info.moves && <MoveList {...info.moves} columns={columns} />}
    </div>
  );
}
