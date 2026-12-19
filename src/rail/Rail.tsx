// Everything beside the board (DESIGN.md 2.1, 2.2): the opponent row, the quiet zone, Ollie's card,
// the Ask Ollie button (or a coach prompt in its place), the shelf, the captured pieces, the whisper
// bar, the secret badge and tray, and the Grown-Up knob and corner. Presentational: every value comes
// in through props and every action goes out through a callback. Each piece sits at its rect from
// computeLayout. On phones Settings and the notebook expand over the board until dismissed.
//
// Landscape: a column to the right of the board. The card is anchored at its bottom and grows upward
// into the quiet zone, which holds whatever is temporary (tiles, badge, picker, Grown-Up moves).
// Portrait: a top strip (opponent row, shelf, knob) and a card under the board with the owl on the
// left; the quiet zone's content shares the card body with the line, above the Ask button.
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SoundName } from '../audio/types';
import type { Color, SecretKind } from '../chess/types';
import type { TableWords } from '../game/tableTalk';
import type { ConceptChip, Mode } from '../coach/types';
import { Corner } from '../grownup/Corner';
import type { CornerProps } from '../grownup/Corner';
import { Knob } from '../grownup/Knob';
import type { Layout, Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { useHeight } from '../ui/hooks';
import { Presence } from '../ui/Presence';
import { UiSoundProvider } from '../ui/sound';
import { AskButton } from './AskButton';
import type { AskButtonProps } from './AskButton';
import { CapturedColumn } from './CapturedColumn';
import { CoachActions, CoachCard, FollowUpButton, QUIET_TOP_GAP } from './CoachCard';
import type { FollowUp, OwlMotion } from './CoachCard';
import { CoachingDock } from './CoachingDock';
import type { CoachingDockProps } from './CoachingDock';
import { OpponentPicker } from './OpponentPicker';
import { OpponentRow } from './OpponentRow';
import type { OpponentStatus, PracticePegs } from './OpponentRow';
import { PromptButtons } from './PromptButtons';
import type { PromptModel } from './PromptButtons';
import { BADGE_HEIGHT, GrownupInfo, QuietItems, QuietZone, hasFixed, hasQuiet, portraitContent } from './QuietZone';
import type { QuietModel } from './QuietZone';
import { portraitBodyPlan, shelfSlots } from './railLogic';
import type { CapturedCode, Level } from './railLogic';
import { SecretBadge } from './SecretBadge';
import { SecretsTray } from './SecretsTray';
import type { TraySecret, TrayStamp } from './SecretsTray';
import { Shelf } from './Shelf';
import type { ShelfProps } from './Shelf';
import { SidePicker } from './SidePicker';
import type { SidePickerProps } from './SidePicker';
import { TableCard } from './TableCard';
import { WhisperBar } from './WhisperBar';
import '../styles/rail.css';

export interface OpponentModel {
  level: Level;
  name: string;
  status: OpponentStatus | string;
  /** tapping the token opens or closes the picker */
  onTokenTap?(): void;
  /** practice: "Practice" with five holes and the pegs so far */
  practice?: PracticePegs | null;
  /** a game between two people: the king of the side to move */
  king?: Color | null;
}

export interface CardModel {
  line: string | null;
  concept?: ConceptChip | null;
  lineKey?: string | number;
  activeSentence?: number | null;
  voiceOn?: boolean;
  onToggleVoice?(): void;
  followUp?: FollowUp | null;
  onWatch?: (() => void) | null;
  /** game start: the two kings */
  sidePicker?: SidePickerProps | null;
  idleHint?: string;
  owl: OwlMotion;
}

export interface RailProps {
  layout: Layout;
  mode: Mode;
  opponent: OpponentModel;
  captured?: { byOpponent: readonly CapturedCode[]; byPlayer: readonly CapturedCode[]; onArrive?(code: CapturedCode): void } | null;
  card: CardModel;
  /** Ollie is switched off: these words take his card's place */
  table?: TableWords | null;
  ask: Omit<AskButtonProps, 'rect'>;
  /** Always-visible color-coded coaching dock (active during live games) */
  dock?: Omit<CoachingDockProps, 'layout' | 'compact' | 'tight'> | null;
  /** a coach prompt in the Ask button's place: nudgePrompt, practiceEndPrompt, playAgainPrompt */
  prompt?: PromptModel | null;
  shelf: Omit<ShelfProps, 'slots' | 'labelTop' | 'inactive' | 'hidden' | 'veiled'>;
  quiet?: QuietModel;
  /** Grown-Up Mode with the whisper bar on */
  whisper?: { share: number; score: string } | null;
  tray?: { secrets: readonly TraySecret[]; stamps?: readonly TrayStamp[]; onReplay(kind: SecretKind): void; onClose(): void } | null;
  knob: { open: boolean; blockedDot?: boolean; onOpen(): void; onClose(): void };
  /** shown while the knob is open */
  corner?: Omit<CornerProps, 'rect' | 'layoutMode' | 'onClose' | 'exiting'> | null;
  /** sounds the controls ask for (`press` on every wooden button) */
  onSound?(name: SoundName): void;
}

const GAP = 12;
/** a line of the player's portrait text (30) and the gap under it */
const LINE_PORTRAIT = 38;

export function Rail(props: RailProps) {
  // the tray and the corner lie over the rail: what they cover fades out and takes no touches
  const covered = !!props.tray || props.knob.open;
  return (
    <UiSoundProvider play={props.onSound}>
      <div className={`rail-root ${props.layout.mode}${props.layout.compact ? ' compact' : ''}${covered ? ' covered' : ''}`} data-mode={props.mode}>
        {props.layout.mode === 'landscape' ? <LandscapeRail {...props} /> : <PortraitRail {...props} />}
      </div>
    </UiSoundProvider>
  );
}

/** The Secrets button glints when a badge tucks in, or when the app asks (later badges). */
function useGlint(external: number | string | null | undefined): [string, () => void] {
  const [own, setOwn] = useState(0);
  return [`${own}:${external ?? 0}`, () => setOwn((n) => n + 1)];
}

function LandscapeRail(p: RailProps) {
  const L = p.layout;
  const r = L.regions;
  const g = L.cardGrowth;
  const rail = L.rail;
  const q = p.quiet ?? {};
  const quietTop = g.minTop + QUIET_TOP_GAP;
  const [cardH, setCardH] = useState(r.card.height);
  const fixedRef = useRef<HTMLDivElement>(null);
  const fixedH = useHeight(fixedRef);
  const maxCard = g.bottom - quietTop - (fixedH > 0 ? fixedH + GAP : 0);
  const quietBottom = g.bottom - cardH - GAP;
  const infoRoom = quietBottom - quietTop - (fixedH > 0 ? fixedH + GAP : 0);
  const shelf = shelfSlots(r.shelf, L.board.x + L.board.width + GAP, L.viewport.width - Math.max(16, L.insets.right));
  const [glint, bumpGlint] = useGlint(p.shelf.secretsGlintKey);
  const covers = !!p.prompt?.second && !p.dock;

  // "Black's move" needs the pill's space in this narrow column; Settings switches the mode too
  const modeSwitch =
    !p.opponent.practice && !p.opponent.king && p.corner
      ? { mode: p.mode, onToggle: () => p.corner?.onMode(p.mode === 'kid' ? 'grownup' : 'kid') }
      : null;

  // When the always-visible CoachingDock is enabled, use a clean flex column between opponentRow and shelf
  // so Ollie's card, the color-coded coaching buttons, and any overlays never overlap.
  if (p.dock !== undefined) {
    const stackTop = r.opponentRow.y + r.opponentRow.height + 10;
    const stackHeight = Math.max(200, r.shelf.y - 12 - stackTop);
    const tight = stackHeight < 470;
    const hasTemp = !!(q.ladder || q.faceDown);
    return (
      <>
        <OpponentRow rect={r.opponentRow} {...p.opponent} modeSwitch={modeSwitch} pickerOpen={!!q.picker} maxRight={r.knobHit.x - 8} />
        <div className={`rail-stack${tight ? ' tight' : ''}`} style={{ left: rail.x, top: stackTop, width: rail.width, height: stackHeight }}>
          {q.picker ? (
            <div className="coach-card level-picker">
              <OpponentPicker {...q.picker} width={rail.width - 24} />
            </div>
          ) : (
            <>
              {q.badge && <div className="badge-space" style={{ height: BADGE_HEIGHT + 4, flex: 'none' }} />}
              {hasTemp && (
                <div className="stack-temp">
                  <QuietItems q={{ ladder: q.ladder, faceDown: q.faceDown }} width={rail.width} arrangement="grid" />
                </div>
              )}
              {q.grownup && (
                <div className="stack-grownup">
                  <GrownupInfo info={q.grownup} exiting={false} columns={2} room={tight ? 116 : 148} />
                </div>
              )}
              {p.table ? (
                <TableCard words={p.table} arrangement="landscape" footer={p.card.sidePicker && <SidePicker {...p.card.sidePicker} />} />
              ) : (
                <CoachCard layout={L} mode={p.mode} {...p.card} inFlow tight={tight} />
              )}
              {p.prompt ? (
                <PromptButtons arrangement="stack" main={p.prompt.main} second={p.prompt.second} celebrate={p.prompt.celebrate} inFlow />
              ) : p.dock ? (
                <CoachingDock {...p.dock} layout="landscape" tight={tight} />
              ) : null}
            </>
          )}
        </div>
        <Shelf {...p.shelf} slots={shelf.slots} labelTop={r.shelfLabels ? r.shelfLabels.y : null} hidden={false} secretsGlintKey={glint} />
        <Shared
          p={p}
          badgeRect={{ x: rail.x, y: stackTop, width: rail.width, height: BADGE_HEIGHT }}
          overlayRect={rail}
          trayArrangement="grid"
          shelfTarget={shelf.slots[2]}
          onGlint={bumpGlint}
        />
      </>
    );
  }

  return (
    <>
      <OpponentRow rect={r.opponentRow} {...p.opponent} pickerOpen={!!q.picker} maxRight={r.knobHit.x - 8} />
      <QuietZone x={rail.x} top={quietTop} width={rail.width} height={quietBottom - quietTop} quiet={q} fixedRef={fixedRef} infoRoom={infoRoom} />
      <CoachCard layout={L} mode={p.mode} {...p.card} maxHeight={maxCard} onHeight={setCardH} />
      {p.prompt ? (
        <PromptButtons rect={covers ? r.prompt : r.ask} arrangement="stack" main={p.prompt.main} second={p.prompt.second} celebrate={p.prompt.celebrate} />
      ) : (
        <AskButton rect={r.ask} {...p.ask} />
      )}
      <Shelf {...p.shelf} slots={shelf.slots} labelTop={r.shelfLabels ? r.shelfLabels.y : null} hidden={covers} secretsGlintKey={glint} />
      <Shared
        p={p}
        badgeRect={{ x: rail.x, y: quietTop, width: rail.width, height: BADGE_HEIGHT }}
        overlayRect={rail}
        trayArrangement="grid"
        shelfTarget={shelf.slots[2]}
        onGlint={bumpGlint}
      />
    </>
  );
}

function PortraitRail(p: RailProps) {
  const L = p.layout;
  const r = L.regions;
  const q = p.quiet ?? {};
  const [glint, bumpGlint] = useGlint(p.shelf.secretsGlintKey);
  const covers = !!p.prompt?.second;

  // the badge rises over the middle of the top strip: what it lies over steps aside until it tucks
  const underBadge = (b: Rect) => !!q.badge && b.x < r.badge.x + r.badge.width + 8 && b.x + b.width > r.badge.x - 8;
  const veiled = r.shelfButtons.flatMap((b, i) => (underBadge(b) ? [i] : []));

  if (p.dock !== undefined) {
    const dockActions = L.compact && !!p.dock && !p.prompt && !p.card.sidePicker;
    // Keep the sheet anchored through its exit animation. Only the header and knob remain above it.
    const overlay = r.modeButton
      ? { ...r.card, y: r.modeButton.y, height: r.card.y + r.card.height - r.modeButton.y }
      : r.card;
    const footer = p.prompt ? (
      <PromptButtons arrangement={p.prompt.second ? 'row' : 'stack'} main={p.prompt.main} second={p.prompt.second} celebrate={p.prompt.celebrate} inFlow />
    ) : p.card.sidePicker ? (
      <div className="portrait-kings">
        <SidePicker {...p.card.sidePicker} size={L.compact ? 48 : 62} gap={28} />
      </div>
    ) : p.dock ? (
      <CoachingDock {...p.dock} layout="portrait" compact={L.compact}>
        {dockActions && <CoachActions onWatch={p.card.onWatch} followUp={p.card.followUp} />}
      </CoachingDock>
    ) : null;

    const hasTemp = !!(q.ladder || q.faceDown);
    const modeSwitch =
      !p.opponent.practice && p.corner
        ? { mode: p.mode, onToggle: () => p.corner?.onMode(p.mode === 'kid' ? 'grownup' : 'kid') }
        : null;
    return (
      <>
        <OpponentRow
          rect={r.opponentRow}
          {...p.opponent}
          modeSwitch={modeSwitch}
          modeButton={r.modeButton}
          pickerOpen={!!q.picker}
          maxRight={L.compact ? undefined : (q.badge ? Math.min(r.shelf.x, r.badge.x) : r.shelf.x) - GAP}
        />
        <Shelf {...p.shelf} slots={r.shelfButtons} labelTop={null} inactive={covers} veiled={veiled} secretsGlintKey={glint} />
        {q.picker ? (
          <div className="coach-card level-picker" style={rectStyle(r.card)}>
            <OpponentPicker {...q.picker} width={r.card.width - 24} tokenSize={44} />
          </div>
        ) : p.table ? (
          <TableCard words={p.table} arrangement="portrait" style={rectStyle(r.card)} footer={footer}>
            {q.grownup && !p.card.sidePicker && !p.prompt && <GrownupInfo info={q.grownup} exiting={false} columns={L.compact ? 1 : 3} room={84} compact />}
          </TableCard>
        ) : (
          <CoachCard
            layout={L}
            mode={p.mode}
            {...p.card}
            onWatch={dockActions ? null : p.card.onWatch}
            followUp={dockActions ? null : p.card.followUp}
            portraitFooter={footer}
          >
            {hasTemp ? (
              <QuietItems q={{ ladder: q.ladder, faceDown: q.faceDown }} width={r.cardLine.width} arrangement="row" room={76} showField={false} />
            ) : q.grownup && !p.card.line && (!L.compact || q.grownup.opening || q.grownup.moves?.moves.length) ? (
              <GrownupInfo info={q.grownup} exiting={false} columns={L.compact ? 1 : 3} room={84} compact />
            ) : null}
          </CoachCard>
        )}
        <Shared
          p={p}
          badgeRect={r.badge}
          overlayRect={overlay}
          trayArrangement="row"
          shelfTarget={r.shelfButtons[2]}
          onGlint={bumpGlint}
          hidePlayerRow
        />
      </>
    );
  }

  // Fallback legacy portrait layout for dev harness when dock is undefined
  const capturedRowH = r.cardLine.y - (r.card.y + 10);
  const need = portraitContent(q);
  const keepLine = !q.tiles && (!!p.card.line || !!p.card.concept);
  const plan = portraitBodyPlan(need.content, need.field, p.card.line ? LINE_PORTRAIT : 0, r.cardLine.height - 4, capturedRowH, keepLine);
  const body = plan.useCapturedRow || keepLine ? { ...r.cardLine, y: r.card.y + 10, height: r.cardLine.height + capturedRowH } : r.cardLine;
  const line = plan.hideLine ? null : p.card.line;
  const room = body.height - 4 - (line ? LINE_PORTRAIT : 0);

  return (
    <>
      <OpponentRow
        rect={r.opponentRow}
        {...p.opponent}
        pickerOpen={!!q.picker}
        maxRight={(q.badge ? Math.min(r.shelf.x, r.badge.x) : r.shelf.x) - GAP}
      />
      <Shelf {...p.shelf} slots={r.shelfButtons} labelTop={null} inactive={covers} veiled={veiled} secretsGlintKey={glint} />
      <CoachCard layout={L} mode={p.mode} {...p.card} line={line} followUp={null} sidePicker={null} portraitBody={body}>
        {hasQuiet(q) ? (
          <>
            <QuietItems q={q} width={r.cardLine.width} arrangement="row" room={room} showField={plan.showField} />
            <Presence value={hasFixed(q) ? null : q.grownup} exitMs={160}>
              {(info, exiting) => <GrownupInfo info={info} exiting={exiting} columns={3} room={room} compact />}
            </Presence>
          </>
        ) : null}
      </CoachCard>
      <PortraitAction p={p} />
      <Shared
        p={p}
        badgeRect={r.badge}
        overlayRect={r.card}
        trayArrangement="row"
        shelfTarget={r.shelfButtons[2]}
        onGlint={bumpGlint}
        hidePlayerRow={plan.useCapturedRow || keepLine}
      />
    </>
  );
}

/** Portrait: the Ask button's place holds a prompt, the two kings, or Ask Ollie (with a follow-up beside it). */
function PortraitAction({ p }: { p: RailProps }) {
  const ask = p.layout.regions.ask;
  if (p.prompt) {
    return (
      <PromptButtons rect={ask} arrangement={p.prompt.second ? 'row' : 'stack'} main={p.prompt.main} second={p.prompt.second} celebrate={p.prompt.celebrate} />
    );
  }
  const pick = p.card.sidePicker;
  if (pick) {
    return (
      <div className="ask-slot kings" style={rectStyle(ask)}>
        <SidePicker onPick={(side) => pick.onPick(side)} size={Math.min(ask.height, 72)} gap={36} />
      </div>
    );
  }
  const follow = p.card.followUp;
  if (!follow) return <AskButton rect={ask} {...p.ask} />;
  const followW = Math.min(200, Math.round(ask.width * 0.36));
  return (
    <>
      <div className="ask-slot follow" style={{ left: ask.x, top: ask.y, width: followW, height: ask.height }}>
        <FollowUpButton mode={p.mode} followUp={follow} />
      </div>
      <AskButton rect={{ ...ask, x: ask.x + followW + GAP, width: ask.width - followW - GAP }} {...p.ask} />
    </>
  );
}

/** The pieces that sit the same way in both orientations: captured pieces, whisper bar, badge, tray, knob, corner. */
function Shared({
  p,
  badgeRect,
  overlayRect,
  trayArrangement,
  shelfTarget,
  onGlint,
  hidePlayerRow,
}: {
  p: RailProps;
  badgeRect: Rect;
  /** The rail, portrait card, or expanded phone sheet. */
  overlayRect: Rect;
  trayArrangement: 'grid' | 'row';
  /** the Secrets button the badge tucks into */
  shelfTarget: Rect;
  onGlint(): void;
  hidePlayerRow?: boolean;
}): ReactNode {
  const r = p.layout.regions;
  const badge = p.quiet?.badge;
  return (
    <>
      {p.captured && (
        <CapturedColumn
          layoutMode={p.layout.mode}
          opponentRect={r.capturedOpponent}
          playerRect={r.capturedPlayer}
          byOpponent={p.captured.byOpponent}
          byPlayer={p.captured.byPlayer}
          showDifference={p.mode === 'grownup'}
          onArrive={p.captured.onArrive}
          hidePlayerRow={hidePlayerRow}
        />
      )}
      {p.whisper && <WhisperBar rect={r.whisperBar} share={p.whisper.share} score={p.whisper.score} />}
      {badge && (
        <SecretBadge
          key={badge.key}
          rect={badgeRect}
          title={badge.title}
          kicker={badge.kicker}
          tuck={badge.tuck}
          holdMs={badge.holdMs}
          target={{ x: shelfTarget.x + shelfTarget.width / 2, y: shelfTarget.y + shelfTarget.height / 2, size: shelfTarget.width }}
          onTap={badge.onTap}
          onTucked={() => {
            onGlint();
            badge.onTucked();
          }}
        />
      )}
      <Presence value={p.tray} exitMs={220}>
        {(tray, exiting) => (
          <SecretsTray
            rect={overlayRect}
            arrangement={trayArrangement}
            secrets={tray.secrets}
            stamps={tray.stamps}
            onReplay={tray.onReplay}
            onClose={tray.onClose}
            exiting={exiting}
          />
        )}
      </Presence>
      <Presence value={p.knob.open ? p.corner : null} exitMs={240}>
        {(corner, exiting) => <Corner {...corner} rect={overlayRect} layoutMode={p.layout.mode} onClose={p.knob.onClose} exiting={exiting} />}
      </Presence>
      <Knob rect={r.knob} hitRect={r.knobHit} open={p.knob.open} blockedDot={p.knob.blockedDot} onOpen={p.knob.onOpen} onClose={p.knob.onClose} />
    </>
  );
}
