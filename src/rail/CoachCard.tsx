// The coach card (DESIGN.md 2.1, 3.5, 3.7, 7.1): one place for all of Ollie's words. At rest it shows
// only the owl. When Ollie speaks, the line appears under him and the card grows upward on a spring
// (k 300, c 30) while the line fades in over 160 ms. In portrait the card spans the board: the owl on
// the left, the line (and the quiet zone's content) on the right above the Ask button.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Color } from '../chess/types';
import type { OpeningLessonId } from '../chess/openingLessons';
import type { ConceptChip, Mode } from '../coach/types';
import { motionPrefs } from '../board/motion';
import { SPRINGS, runSpring } from '../board/spring';
import type { SpringHandle } from '../board/spring';
import type { Layout, Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { useHeight, useLastValue, usePresence } from '../ui/hooks';
import { PlayIcon, SpeakerOffIcon, SpeakerOnIcon } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import { OwlWindow } from './OwlWindow';
import { cardSize, sentencesOf } from './railLogic';
import { SidePicker } from './SidePicker';

export interface FollowUp {
  /** "Show me" after a question, "Tell me more" in Grown-Up Mode (7.2). Never more than one */
  label: string;
  onPress(): void;
}

export interface OwlMotion {
  /** tilts while the microphone is open */
  listening?: boolean;
  /** change it at the start of each spoken sentence: the owl dips 3px */
  sentenceKey?: number | null;
  /** change it for the quiet praise: the owl nods */
  nodKey?: number | null;
  /** tapping the owl (the nudge's "show") */
  onTap?(): void;
}

export interface CoachCardProps {
  layout: Layout;
  mode: Mode;
  /** what Ollie is saying, or null at rest */
  line: string | null;
  /** Real chess concept chip displayed above Ollie's line */
  concept?: ConceptChip | null;
  /** a new key replays the fade even when the words repeat */
  lineKey?: string | number;
  /** the sentence being spoken: it reads in ink and the others soften (a read-along for the player) */
  activeSentence?: number | null;
  /** Voice toggle right on Ollie's card */
  voiceOn?: boolean;
  onToggleVoice?(): void;
  /** landscape: a small button under the line. Portrait: the rail puts it beside the Ask button */
  followUp?: FollowUp | null;
  /** "Watch" button to animate the 1-3 move sequence right over the board */
  onWatch?: (() => void) | null;
  /** game start, landscape: the two kings under the line. Portrait: the rail puts them in the Ask slot */
  sidePicker?: { onPick(side: Color): void; onPickOpening?(id: OpeningLessonId): void } | null;
  owl: OwlMotion;
  /** landscape: how tall the card may grow before it would cover the quiet zone's content */
  maxHeight?: number;
  /** landscape: the card's target height whenever it changes, so the quiet zone can end above it */
  onHeight?(height: number): void;
  /** renders cleanly inside a flex container (landscape rail stack) without overlapping absolute geometry */
  inFlow?: boolean;
  /** shorter landscape viewports (e.g. iPad Safari with URL/tab bar) shrink owl/type so nothing clips */
  tight?: boolean;
  /** portrait: footer controls rendered cleanly at the bottom of the card's right column */
  portraitFooter?: ReactNode;
  /** portrait: the quiet zone's content, under the line in the card body */
  children?: ReactNode;
  /** portrait: the body's rect when the rail moves it (it may take the captured row); default cardLine */
  portraitBody?: Rect;
}

/** the gap the quiet zone keeps under the opponent row, so the token and the tiles stay 12 apart */
export const QUIET_TOP_GAP = 14;

export function CoachCard(props: CoachCardProps) {
  if (props.inFlow && props.layout.mode === 'landscape') return <FlowLandscapeCard {...props} />;
  return props.layout.mode === 'landscape' ? <LandscapeCard {...props} /> : <PortraitCard {...props} />;
}

function lineClass(mode: Mode, portrait: boolean, exiting: boolean): string {
  return `coach-line ${mode}${portrait ? ' portrait' : ''}${exiting ? ' exiting' : ''}`;
}

/** The line, one span per sentence when a sentence is being spoken. */
function LineText({ text, active }: { text: string; active?: number | null }) {
  const parts = sentencesOf(text);
  if (active === null || active === undefined || parts.length < 2) return <>{text}</>;
  return (
    <>
      {parts.map((s, i) => (
        <span key={i} className={i === active ? 'sentence now' : 'sentence'}>
          {s}
          {i < parts.length - 1 ? ' ' : ''}
        </span>
      ))}
    </>
  );
}

function VoiceToggleButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <Pressable
      className={`voice-toggle${on ? ' on' : ''}`}
      testId="voice-toggle"
      aria-pressed={on}
      aria-label={on ? 'Turn Ollie voice off' : 'Turn Ollie voice on'}
      title={on ? 'Voice on (tap to mute)' : 'Voice off (tap to hear Ollie)'}
      onPress={onToggle}
    >
      {on ? <SpeakerOnIcon size={18} stroke={2.1} /> : <SpeakerOffIcon size={18} stroke={2.1} />}
    </Pressable>
  );
}

function ConceptBadge({ concept, mode }: { concept: ConceptChip; mode: Mode }) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [concept.chip, concept.detail]);
  const canExpand = mode === 'kid' && !!concept.detail;
  return (
    <div className="concept-wrap">
      <button
        type="button"
        className={`concept-chip${expanded ? ' expanded' : ''}`}
        data-testid="concept-chip"
        disabled={!canExpand}
        title={canExpand ? 'Tap to see move notation' : undefined}
        onClick={() => canExpand && setExpanded((v) => !v)}
      >
        {concept.chip}
      </button>
      {expanded && concept.detail && (
        <p className="concept-detail" data-testid="concept-detail">
          {concept.detail}
        </p>
      )}
    </div>
  );
}

/** Landscape card inside a flex rail stack: automatically fills spare height and never overlaps dock or overlays. */
function FlowLandscapeCard({
  layout,
  mode,
  line,
  concept,
  lineKey,
  activeSentence,
  voiceOn = false,
  onToggleVoice,
  followUp,
  onWatch,
  sidePicker,
  owl,
  tight = false,
}: CoachCardProps) {
  const railW = layout.rail.width;
  const hasBody = !!line || !!concept || !!followUp || !!onWatch || !!sidePicker;
  const owlH = hasBody ? (tight ? 84 : 104) : tight ? 118 : 156;
  return (
    <div className={`coach-card landscape flow${tight ? ' tight' : ''}`} data-testid="coach-card" data-mode={mode}>
      <div className="coach-card-owl" style={{ height: owlH }}>
        <OwlWindow width={railW} height={owlH} baseHeight={188} {...owl} />
        {onToggleVoice && <VoiceToggleButton on={voiceOn} onToggle={onToggleVoice} />}
      </div>
      <div className="coach-card-flow-body">
        {(concept || followUp || onWatch) && (
          <div className="portrait-chip-row">
            {concept && <ConceptBadge concept={concept} mode={mode} />}
            {(onWatch || followUp) && (
              <div className="chip-actions">
                {onWatch && (
                  <Pressable className="watch-pill" testId="watch-why" aria-label="Watch the moves on the board" onPress={onWatch}>
                    <PlayIcon size={12} stroke={2.4} />
                    <span>Watch</span>
                  </Pressable>
                )}
                {followUp && (
                  <Pressable className="portrait-followup" testId="follow-up" onPress={followUp.onPress}>
                    {followUp.label}
                  </Pressable>
                )}
              </div>
            )}
          </div>
        )}
        {line ? (
          <p key={lineKey ?? line} className={lineClass(mode, false, false)} data-testid="coach-line">
            <LineText text={line} active={activeSentence} />
          </p>
        ) : (
          !sidePicker && (
            <p className="coach-idle-hint">Tap a button below or ask Ollie a question.</p>
          )
        )}
        {sidePicker && (
          <div className="card-kings">
            <SidePicker onPick={(side) => sidePicker.onPick(side)} onPickOpening={sidePicker.onPickOpening} />
          </div>
        )}
      </div>
    </div>
  );
}

function LandscapeCard({
  layout,
  mode,
  line,
  concept,
  lineKey,
  activeSentence,
  voiceOn = false,
  onToggleVoice,
  followUp,
  sidePicker,
  owl,
  maxHeight,
  onHeight,
}: CoachCardProps) {
  const rail = layout.rail;
  const g = layout.cardGrowth;
  const restOwl = layout.regions.card.height;
  const hasBody = !!line || !!concept || !!followUp || !!sidePicker;
  const presence = usePresence(hasBody, 160);
  const shownLine = useLastValue(line);
  const shownConcept = useLastValue(concept ?? null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyH = useHeight(bodyRef);
  const hardMax = g.bottom - (g.minTop + QUIET_TOP_GAP);
  const size = cardSize({ restOwl, owlShrunk: g.owlShrunk, body: hasBody ? bodyH : 0, maxHeight: maxHeight ?? hardMax, hardMax });

  const cardRef = useRef<HTMLDivElement>(null);
  const shown = useRef<number | null>(null);
  const spring = useRef<SpringHandle | null>(null);
  const bottom = useRef(g.bottom);
  bottom.current = g.bottom;
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const apply = (h: number) => {
      shown.current = h;
      el.style.top = `${bottom.current - h}px`;
      el.style.height = `${h}px`;
    };
    if (shown.current === null || motionPrefs.reduced || Math.abs(shown.current - size.height) < 0.5) {
      if (!spring.current?.running) apply(size.height);
      else spring.current.retarget([size.height]);
      return;
    }
    if (spring.current?.running) {
      spring.current.retarget([size.height]);
      return;
    }
    spring.current = runSpring({
      from: [shown.current],
      to: [size.height],
      config: SPRINGS.card,
      onUpdate: (x) => apply(x[0]),
    });
  }, [size.height, g.bottom]);
  useEffect(() => () => spring.current?.stop(), []);
  useEffect(() => onHeight?.(size.height), [size.height, onHeight]);

  const shownFollow = useLastValue(followUp);
  const shownPicker = useLastValue(sidePicker);
  const lineText = line ?? (presence.exiting ? shownLine : null);
  const chip = concept ?? (presence.exiting ? shownConcept : null);
  const follow = followUp ?? (presence.exiting ? shownFollow : null);
  const picker = sidePicker ?? (presence.exiting ? shownPicker : null);
  const bodyMaxH = Math.max(0, size.height - size.owl);
  return (
    <div className="coach-card landscape" data-testid="coach-card" data-mode={mode} ref={cardRef} style={{ left: rail.x, width: rail.width }}>
      <div className="coach-card-owl" style={{ height: size.owl }}>
        <OwlWindow width={rail.width} height={size.owl} baseHeight={restOwl} {...owl} />
        {onToggleVoice && <VoiceToggleButton on={voiceOn} onToggle={onToggleVoice} />}
      </div>
      <div className="coach-card-body" style={{ top: size.owl, maxHeight: bodyMaxH > 0 ? bodyMaxH : undefined }}>
        <div className="coach-card-measure" ref={bodyRef}>
          {presence.mounted && chip && <ConceptBadge concept={chip} mode={mode} />}
          {presence.mounted && lineText && (
            <p key={lineKey ?? lineText} className={lineClass(mode, false, presence.exiting)} data-testid="coach-line">
              <LineText text={lineText} active={activeSentence} />
            </p>
          )}
          {presence.mounted && follow && <FollowUpButton mode={mode} followUp={follow} exiting={presence.exiting} />}
          {presence.mounted && picker && (
            <div className={presence.exiting ? 'card-kings exiting' : 'card-kings'}>
              <SidePicker onPick={(side) => sidePicker?.onPick(side)} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PortraitCard({
  layout,
  mode,
  line,
  concept,
  lineKey,
  activeSentence,
  voiceOn = false,
  onToggleVoice,
  followUp,
  onWatch,
  owl,
  children,
  portraitBody,
  portraitFooter,
}: CoachCardProps) {
  const card = layout.regions.card;
  const owlW = layout.viewport.width < 520 ? Math.min(112, Math.round(card.width * 0.28)) : Math.min(184, layout.regions.cardOwl.width);
  if (portraitFooter) {
    return (
      <div className="coach-card portrait dock-layout" data-testid="coach-card" data-mode={mode} style={rectStyle(card)}>
        <div className="coach-card-owl" style={{ width: owlW, height: card.height }}>
          <OwlWindow width={owlW} height={card.height} {...owl} />
          {onToggleVoice && <VoiceToggleButton on={voiceOn} onToggle={onToggleVoice} />}
        </div>
        <div className="coach-card-portrait-col">
          <div className="coach-card-portrait-top">
            {(concept || followUp || onWatch) && (
              <div className="portrait-chip-row">
                {concept && <ConceptBadge concept={concept} mode={mode} />}
                {(onWatch || followUp) && (
                  <div className="chip-actions">
                    {onWatch && (
                      <Pressable className="watch-pill" testId="watch-why" aria-label="Watch the moves on the board" onPress={onWatch}>
                        <PlayIcon size={12} stroke={2.4} />
                        <span>Watch</span>
                      </Pressable>
                    )}
                    {followUp && (
                      <Pressable className="portrait-followup" testId="follow-up" onPress={followUp.onPress}>
                        {followUp.label}
                      </Pressable>
                    )}
                  </div>
                )}
              </div>
            )}
            {line ? (
              <p key={lineKey ?? line} className={lineClass(mode, true, false)} data-testid="coach-line">
                <LineText text={line} active={activeSentence} />
              </p>
            ) : (
              !concept && !children && (
                <p className="coach-idle-hint">Tap a button below or ask Ollie a question.</p>
              )
            )}
            {children && <div className="card-quiet">{children}</div>}
          </div>
          <div className="coach-card-portrait-foot">{portraitFooter}</div>
        </div>
      </div>
    );
  }
  const owlRect = layout.regions.cardOwl;
  const body = portraitBody ?? layout.regions.cardLine;
  const presence = usePresence(!!line || !!concept, 160);
  const shownLine = useLastValue(line);
  const shownConcept = useLastValue(concept ?? null);
  const lineText = line ?? (presence.exiting ? shownLine : null);
  const chip = concept ?? (presence.exiting ? shownConcept : null);
  return (
    <div className="coach-card portrait" data-testid="coach-card" data-mode={mode} style={rectStyle(card)}>
      <div className="coach-card-owl" style={{ width: owlRect.width, height: card.height }}>
        <OwlWindow width={owlRect.width} height={card.height} {...owl} />
        {onToggleVoice && <VoiceToggleButton on={voiceOn} onToggle={onToggleVoice} />}
      </div>
      <div className="coach-card-body portrait" style={{ left: body.x - card.x, top: body.y - card.y, width: body.width, height: body.height }}>
        {presence.mounted && chip && <ConceptBadge concept={chip} mode={mode} />}
        {presence.mounted && lineText && (
          <p key={lineKey ?? lineText} className={lineClass(mode, true, presence.exiting)} data-testid="coach-line">
            <LineText text={lineText} active={activeSentence} />
          </p>
        )}
        {children && <div className="card-quiet">{children}</div>}
      </div>
    </div>
  );
}

export function FollowUpButton({ mode, followUp, exiting }: { mode: Mode; followUp: FollowUp; exiting?: boolean }) {
  const kid = mode === 'kid';
  return (
    <Pressable
      className={`wood-pill maple follow-up${kid ? ' kid' : ''}${exiting ? ' exiting' : ''}`}
      kid={kid}
      testId="follow-up"
      onPress={followUp.onPress}
    >
      {followUp.label}
    </Pressable>
  );
}
