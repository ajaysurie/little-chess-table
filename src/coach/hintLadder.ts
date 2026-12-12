// "What do I do now?" — 1-tap concept-driven chess teaching.
// Shows the top suggested move right away with a solid idea arrow, a real chess concept chip,
// a clear explanation of WHY it is good, and an optional faint 2nd arrow for a different idea.
// Tapping "Another idea" (or pressing "What do I do now?" again) cycles to the 2nd suggestion.
import { classifyMoveConcept, suggestIdeas } from '../chess/concepts';
import type { MoveConcept } from '../chess/concepts';
import { fenKey, tryLoad } from '../chess/rules';
import type { PositionFacts, Square } from '../chess/types';
import { sequenceDemo } from './demos';
import { finishPlan, noLinePlan } from './plans';
import type { CoachPlan, Mark, Mode } from './types';

export type HintSubject = 'mate' | 'check' | 'take' | 'save' | 'best' | 'tactic' | 'none';
export type SaveKind = 'move' | 'guard' | 'capture';
export type BestKind = 'castle' | 'develop' | 'centre' | 'capture' | 'check' | 'other';
/** The tactics a face-down medallion can start a hint for. */
export type TacticSecret = 'fork' | 'pin' | 'discoveredCheck';

export interface HintState {
  /** fenKey of the position these ideas belong to */
  key: string;
  subject: HintSubject;
  /** UCI of the currently shown move; '' when none */
  uci: string;
  /** index into `ideas` (0 = primary, 1 = alternative) */
  index: number;
  /** cached ideas for this position */
  ideas: MoveConcept[];
  focus?: Square;
  secret?: TacticSecret;
  /** retained for compatibility: 3 means the move arrow is shown */
  step: 0 | 1 | 2 | 3;
}

export interface HintContext {
  oppName: string;
  level: number;
  /** set when a face-down medallion was tapped: highlight that specific tactic */
  secret?: TacticSecret;
  sanOf?: (uci: string) => string;
}

function subjectFromConcept(c: MoveConcept, secret?: TacticSecret): HintSubject {
  if (secret) return 'tactic';
  switch (c.id) {
    case 'checkmate':
      return 'mate';
    case 'escape-check':
      return 'check';
    case 'win-piece':
      return 'take';
    case 'save-piece':
    case 'defend':
      return 'save';
    case 'fork':
    case 'pin':
    case 'skewer':
    case 'discovered-attack':
      return 'tactic';
    default:
      return 'best';
  }
}

function buildIdeas(facts: PositionFacts, mode: Mode, ctx: HintContext): MoveConcept[] {
  const c = tryLoad(facts.fen);
  if (!c || c.turn() !== facts.player || c.moves().length === 0) return [];
  if (ctx.secret) {
    const motif = facts.motifs.find(
      (x) => x.kind === ctx.secret && x.status === 'available' && x.confirmed && x.by === facts.player,
    );
    if (motif) {
      const special = classifyMoveConcept(facts.fen, motif.move.uci, { motif, engineConfirmed: true });
      if (special) return [special];
    }
  }
  return suggestIdeas(facts, mode);
}

function planForIdea(ideas: readonly MoveConcept[], index: number, mode: Mode, facts: PositionFacts): CoachPlan {
  const chosen = ideas[index];
  const alt = ideas.length > 1 ? ideas[(index + 1) % ideas.length] : null;
  const marks: Mark[] = [...chosen.marks];
  if (alt && (alt.move.from !== chosen.move.from || alt.move.to !== chosen.move.to)) {
    marks.push({ type: 'arrow-idea', from: alt.move.from, to: alt.move.to, faint: true });
  }
  const text = mode === 'grownup' ? chosen.grownupLine : chosen.kidLine;
  const seq = chosen.pv && chosen.pv.length > 0 ? chosen.pv : [chosen.move.uci];
  const demo = sequenceDemo(facts.fen, seq, facts.player, 3) ?? undefined;
  return {
    marks,
    lineId: `concept.${chosen.id}`,
    slots: { san: chosen.move.san, chip: chosen.chip },
    directText: text,
    concept: { chip: chosen.chip, term: chosen.term, detail: chosen.grownupLine },
    ...(alt ? { followUp: 'another-idea' as const } : {}),
    ...(demo ? { demo } : {}),
  };
}

/**
 * Returns the next suggested move for this position.
 * First press shows the top concept move immediately with its arrow and chess explanation
 * (plus a faint arrow for a second distinct idea when available). Pressing again or tapping
 * "Another idea" cycles to the second suggestion.
 */
export function nextHint(
  state: HintState | undefined,
  facts: PositionFacts,
  mode: Mode,
  ctx: HintContext,
): { plan: CoachPlan; state: HintState } {
  const key = fenKey(facts.fen);
  const samePosition = !!state && state.key === key && (!ctx.secret || state.secret === ctx.secret) && state.ideas.length > 0;

  if (!samePosition) {
    const ideas = buildIdeas(facts, mode, ctx);
    if (ideas.length === 0) {
      return {
        plan: noLinePlan(),
        state: { key, subject: 'none', uci: '', index: 0, ideas: [], step: 0 },
      };
    }
    const chosen = ideas[0];
    const nextState: HintState = {
      key,
      subject: subjectFromConcept(chosen, ctx.secret),
      uci: chosen.move.uci,
      index: 0,
      ideas,
      focus: chosen.move.from,
      ...(ctx.secret ? { secret: ctx.secret } : {}),
      step: 3,
    };
    return { plan: finishPlan(planForIdea(ideas, 0, mode, facts), facts), state: nextState };
  }

  const nextIndex = state.ideas.length > 1 ? (state.index + 1) % state.ideas.length : 0;
  const chosen = state.ideas[nextIndex];
  const nextState: HintState = {
    ...state,
    subject: subjectFromConcept(chosen, state.secret),
    uci: chosen.move.uci,
    index: nextIndex,
    focus: chosen.move.from,
    step: 3,
  };
  return { plan: finishPlan(planForIdea(state.ideas, nextIndex, mode, facts), facts), state: nextState };
}
