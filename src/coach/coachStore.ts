// Ollie, the coach (DESIGN.md 7, 9.3): one card for all his words, the marks he draws, the question tiles
// and his voice. The coach machine:
//
//   idle -> tilesOpen (tap Ask Ollie) -> thinking (a tile, typed or heard text) -> speaking -> resting
//   resting -> idle after 20 s, or when a piece is touched or a move is made (the card closes, marks clear)
//   any -> idle when Ask Ollie is pressed while he speaks
//
// The nudge, the secret badge, the game's start and end and the demos enter at `speaking` with their fixed
// lines (say()). The tiles stay up under an answer, so the next step of the hint ladder is one tap away.
// Every chess statement comes from buildPositionFacts and the plans (7.5, 7.6); nothing here judges a move.
import { create } from 'zustand';
import { playSound, setDucked } from '../audio/sound';
import { buildPositionFacts } from '../chess/facts';
import { fenKey, tryLoad } from '../chess/rules';
import type { Color, PieceSymbol, PositionFacts, Square } from '../chess/types';
import type { Analyst } from '../engine/analyst';
import { within } from '../engine/appEngines';
import type { DemoScript as BoardDemoScript } from '../board/types';
import type { DemoScript } from './demos';
import { explainDemo } from './demos';
import { nextHint } from './hintLadder';
import type { HintState, TacticSecret } from './hintLadder';
import { intentForTile, parseAlternatives, questionFor } from './intents';
import type { Tile } from './intents';
import { NO_LINE, hasLine, renderLine } from './lines';
import { planFor } from './plans';
import type { CoachPlan, ConceptChip, Mark, Mode, ParsedIntent } from './types';
import { createSpeaker } from './voice/speak';
import type { Speaker, SpeakerMode } from './voice/speak';
import { splitSentences } from './llm/checks';
import { askModel, isSetUp } from './llm/client';
import type { LlmAllowed, LlmRequest, LlmSettings, LlmTurn } from './llm/types';

export type CoachPhase = 'idle' | 'tilesOpen' | 'listening' | 'thinking' | 'speaking' | 'resting';
export type MicState = 'unsupported' | 'off' | 'ready' | 'blocked';

/** What the coach needs to know about the table when he answers. */
export interface CoachSnapshot {
  fen: string;
  player: Color;
  mode: Mode;
  level: number;
  /** "Sleepy Cub" */
  oppName: string;
  playerName: string;
  /** the piece in the player's hand */
  selected: Square | null;
  /** where the player's last move landed */
  lastMovedSquare: Square | null;
  lastOpponentMove?: { fenBefore: string; uci: string; gift: boolean };
  /** speak lines aloud ("Ollie's voice": on in Kid Mode, off in Grown-Up Mode by default) */
  speak: boolean;
  /** a game is on the board (not choosing a side) */
  inGame: boolean;
  /** Ollie is at the table. When false he says nothing, draws nothing and answers nothing */
  present: boolean;
  /** optional language model settings for rewording answers */
  llm?: LlmSettings;
}

/** The game side of the table, registered once by the game store. */
export interface CoachHost {
  snapshot(): CoachSnapshot;
  analyst(): Analyst | null;
  takeBack(): void;
  newGame(): void;
  /** at setup Ask Ollie repeats the invitation to choose a side */
  greet(): void;
  startDemo(script: DemoScript): void;
}

export interface FollowUpView {
  label: 'Show me' | 'Tell me more' | 'Another idea';
}

export interface CoachState {
  phase: CoachPhase;
  /** the question tiles are up (in tilesOpen, and under an answer) */
  tiles: boolean;
  line: string | null;
  /** Real chess concept chip displayed above the answer line (e.g. "Develop", "Fork", "Castle") */
  concept: ConceptChip | null;
  lineKey: number;
  /** the sentence being spoken (the read-along), or null */
  activeSentence: number | null;
  /** changes at each spoken sentence start: the owl dips */
  sentenceKey: number;
  /** changes for the quiet praise: the owl nods */
  nodKey: number;
  /** coach marks on the board (3.6) */
  marks: Mark[];
  followUp: FollowUpView | null;
  /** true when the current answer has a 1-3 move animated board preview ("Watch") */
  canWatch: boolean;
  mic: MicState;

  askTap(): void;
  /** Ask Ollie pressed while he speaks: the speech stops and the card closes */
  stop(): void;
  tile(id: Tile): void;
  /** a final speech result (or __sct.hear): the parser runs over the alternatives */
  hear(alternatives: readonly string[]): void;
  /** typed text ("Ask Ollie anything") */
  ask(text: string): void;
  showMe(): void;
  /** Plays the 1-3 move animated preview for the current explanation right over the board */
  watch(): void;
  /** Speak the current line aloud on demand (even when auto-voice is off) */
  speakCurrent(): void;
  /** a fixed line from the game (greeting, nudge, badge, demo, game end) */
  say(text: string, opts?: SayOptions): void;
  /** marks with no words (the nudge's show step draws them with its line through say) */
  setMarks(marks: Mark[]): void;
  /** a piece was touched: keeps suggested move arrows on screen until a move is actually played */
  touch(): void;
  /** a tap on the board: open tiles close */
  boardTap(): void;
  /** the face-down medallion: the hint for that tactic */
  tacticHint(secret: TacticSecret): void;
  /** the quiet praise: the owl nods with the nod note, no words */
  nod(): void;
  close(): void;
}

export interface SayOptions {
  marks?: Mark[];
  concept?: ConceptChip | null;
  /** optional 1-3 move animated preview ("Watch") */
  demo?: BoardDemoScript | null;
  /** stays up until the game moves on (greeting, nudge, game end): no 20 s rest */
  persist?: boolean;
  /** keep the tiles up (default: a fixed line takes the card) */
  keepTiles?: boolean;
  /** unprompted messages (greetings, praise, game end) stay text-only unless explicitly spoken */
  unprompted?: boolean;
}

const REST_MS = 20_000;
const TEXT_MS_PER_SENTENCE = 1200;
const FACTS_WAIT_MS = 900;

let host: CoachHost | null = null;
let speaker: Speaker = createSpeaker({ mode: 'none' });
let speechUnlocked = false;
/** a line shown before speech could start (real voice before the first touch) */
let pendingSpeech: { text: string; lineKey: number; mode: Mode } | null = null;
let restTimer: ReturnType<typeof setTimeout> | null = null;
let textTimer: ReturnType<typeof setTimeout> | null = null;
/** bumps with every new line or close: a finished speech only moves on if it is still current */
let speechSerial = 0;
/** bumps with every new question: a late answer to an older one is dropped */
let answerSerial = 0;
let hint: HintState | undefined;
let hintQuestion: string | null = null;
let takeKey = '';
let takePresses = 0;
let lastFollow: { kind: 'take' | 'hint'; intent: ParsedIntent } | null = null;
let lastDemo: BoardDemoScript | null = null;
let lastSpoken: string | null = null;
let llmHistory: LlmTurn[] = [];
let llmAbort: AbortController | null = null;

/** Register the game side and choose the voice: real speech, the test recorder, or text only. */
export function initCoach(opts: { host: CoachHost; voice: SpeakerMode; voiceURI?: string; rate?: number; remoteTts?: boolean }): Speaker {
  host = opts.host;
  speaker = createSpeaker({
    mode: opts.voice,
    voiceURI: opts.voiceURI,
    rate: opts.rate,
    remoteTts: opts.remoteTts,
    // sounds drop to 35% while Ollie speaks (5.4)
    onSpeakingChange: (speaking) => setDucked(speaking),
  });
  speechUnlocked = opts.voice !== 'real';
  return speaker;
}

export function coachSpeaker(): Speaker {
  return speaker;
}

/**
 * The first touch of the session (trap 3): iOS only speaks after speech started inside a gesture. A line
 * shown before that (the greeting) is spoken now if it is still on the card.
 */
export function unlockSpeech(): void {
  if (speechUnlocked) return;
  speechUnlocked = true;
  speaker.unlock();
  const pending = pendingSpeech;
  pendingSpeech = null;
  if (!pending) return;
  // the touch may be the very tap that answers the line (a king): wait for it to land
  setTimeout(() => {
    const s = useCoach.getState();
    if (s.lineKey === pending.lineKey && s.line === pending.text) speakNow(pending.text, pending.mode, pending.lineKey, s.phase === 'resting' && !restTimer);
  }, 400);
}

function snapshot(): CoachSnapshot | null {
  try {
    return host?.snapshot() ?? null;
  } catch {
    return null;
  }
}

/** The table as Ollie sees it, or null when he is switched off: every answer starts here. */
function presentSnapshot(): CoachSnapshot | null {
  const snap = snapshot();
  return snap?.present ? snap : null;
}

function clearTimers(): void {
  if (restTimer) clearTimeout(restTimer);
  if (textTimer) clearTimeout(textTimer);
  restTimer = null;
  textTimer = null;
}

function render(id: string, mode: Mode, slots: Record<string, string | undefined>): string | null {
  if (!id || id === NO_LINE || !hasLine(id, mode)) return null;
  try {
    return renderLine(id, mode, slots);
  } catch {
    return null;
  }
}

/** After a line is said: rest, and close the card after 20 s unless it persists. */
function toResting(serial: number, persist: boolean): void {
  if (serial !== speechSerial) return;
  useCoach.setState({ phase: 'resting', activeSentence: null });
  if (restTimer) clearTimeout(restTimer);
  restTimer = persist
    ? null
    : setTimeout(() => {
        if (serial === speechSerial) useCoach.getState().close();
      }, REST_MS);
}

/** Speaks (or shows, with the voice off) the current line. */
function speakNow(text: string, mode: Mode, lineKey: number, persist: boolean): void {
  const serial = speechSerial;
  if (useCoach.getState().lineKey !== lineKey) return;
  useCoach.setState({ phase: 'speaking', activeSentence: 0 });
  lastSpoken = text;
  void speaker
    .speak(text, mode, {
      onSentenceStart: (index) => {
        if (serial !== speechSerial) return;
        useCoach.setState((s) => ({ activeSentence: index, sentenceKey: s.sentenceKey + 1 }));
      },
    })
    .then(() => toResting(serial, persist));
}

/** Puts a line on the card and speaks it: the `speaking` state, then `resting`. */
function showLine(text: string, mode: Mode, opts: { persist: boolean; speak: boolean }): void {
  clearTimers();
  speaker.stop();
  const serial = ++speechSerial;
  const lineKey = useCoach.getState().lineKey + 1;
  useCoach.setState({ line: text, lineKey, activeSentence: null });
  if (!opts.speak) {
    // Grown-Up Mode reads by default: the line stays as text for 1.2 s per sentence before resting
    useCoach.setState({ phase: 'speaking' });
    lastSpoken = text;
    textTimer = setTimeout(() => toResting(serial, opts.persist), TEXT_MS_PER_SENTENCE * Math.max(1, splitSentences(text).length));
    return;
  }
  if (!speechUnlocked) {
    // a real voice cannot start before the first touch: show it now, speak it then
    pendingSpeech = { text, lineKey, mode };
    toResting(serial, opts.persist);
    return;
  }
  speakNow(text, mode, lineKey, opts.persist);
}

async function factsFor(snap: CoachSnapshot): Promise<PositionFacts | null> {
  let lines;
  const analyst = host?.analyst() ?? null;
  if (analyst) {
    const mine = snap.fen.split(' ')[1] === snap.player;
    const search = analyst.pending(snap.fen, 'facts') ?? (mine ? analyst.analyse(snap.fen, 'facts') : null);
    lines = (await within(search, FACTS_WAIT_MS))?.lines;
  }
  try {
    return buildPositionFacts({ fen: snap.fen, player: snap.player, lines, lastOpponentMove: snap.lastOpponentMove });
  } catch {
    return null;
  }
}

function resetForPosition(fen: string): void {
  const key = fenKey(fen);
  if (key !== takeKey) {
    takeKey = key;
    takePresses = 0;
    hintQuestion = null;
  }
}

function abortLlm(): void {
  if (llmAbort) {
    llmAbort.abort();
    llmAbort = null;
  }
}

const PIECE_WORDS: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

function buildLlmRequest(
  question: string,
  plan: CoachPlan,
  draft: string,
  facts: PositionFacts,
  mode: Mode,
  tier: 'tile' | 'chat' = 'tile',
): LlmRequest {
  const squares = new Set<string>();
  const pieces = new Set<string>();
  const moves = new Set<string>();

  for (const t of [...facts.myDanger, ...facts.myChances]) {
    squares.add(t.from);
    squares.add(t.to);
    squares.add(t.victimSquare);
    pieces.add(PIECE_WORDS[t.attackerPiece]);
    pieces.add(PIECE_WORDS[t.victimPiece]);
  }
  if (facts.best) {
    moves.add(facts.best.san);
    moves.add(facts.best.uci);
    const bPiece = tryLoad(facts.fen)?.get(facts.best.uci.slice(0, 2) as Square)?.type;
    if (bPiece) pieces.add(PIECE_WORDS[bPiece]);
  }
  for (const a of facts.alternatives) {
    moves.add(a.san);
    moves.add(a.uci);
  }
  if (facts.lastOpponentMove) {
    squares.add(facts.lastOpponentMove.from);
    squares.add(facts.lastOpponentMove.to);
    pieces.add(PIECE_WORDS[facts.lastOpponentMove.piece]);
    if (facts.lastOpponentMove.captured) pieces.add(PIECE_WORDS[facts.lastOpponentMove.captured]);
    moves.add(facts.lastOpponentMove.san);
  }
  for (const m of plan.marks) {
    if (m.square) squares.add(m.square);
    if (m.from) squares.add(m.from);
    if (m.to) squares.add(m.to);
    for (const s of m.squares ?? []) squares.add(s);
  }
  // In free-form chat, allow mentioning any piece type on the board so explanations ("a knight jumps over pawns") aren't rejected.
  if (tier === 'chat') {
    for (const p of Object.values(PIECE_WORDS)) pieces.add(p);
  }

  const allowed: LlmAllowed =
    mode === 'kid'
      ? { squares: [], pieces: [...pieces], moves: [] }
      : { squares: [...squares], pieces: [...pieces], moves: [...moves] };

  return {
    question,
    facts: {
      plan: { lineId: plan.lineId, ask: Boolean(plan.ask), slots: plan.slots },
      concept: plan.concept ? { chip: plan.concept.chip, term: plan.concept.term } : undefined,
      inCheck: facts.inCheck,
      phase: facts.phase,
      opening: facts.opening?.name,
      lastOpponentMove: facts.lastOpponentMove
        ? {
            piece: PIECE_WORDS[facts.lastOpponentMove.piece],
            san: mode === 'kid' ? undefined : facts.lastOpponentMove.san,
            purposes: facts.lastOpponentMove.purposes.slice(0, 3),
          }
        : undefined,
      myDanger: facts.myDanger.slice(0, 3).map((t) => ({
        piece: PIECE_WORDS[t.victimPiece],
        attacker: PIECE_WORDS[t.attackerPiece],
        kind: t.kind,
        square: mode === 'kid' ? undefined : t.victimSquare,
      })),
      myChances: facts.myChances.slice(0, 3).map((t) => ({
        piece: PIECE_WORDS[t.attackerPiece],
        target: PIECE_WORDS[t.victimPiece],
        kind: t.kind,
        square: mode === 'kid' ? undefined : t.victimSquare,
      })),
      bestMove: mode === 'kid' ? undefined : facts.best?.san,
    },
    draft,
    mode,
    tier,
    conceptTerm: plan.concept?.term,
    history: llmHistory.slice(-3),
    allowed,
    factIds: [],
  };
}

/** Marks at once, then the line (7.5). A plan with no line keeps the question already on the card. */
async function present(
  plan: CoachPlan,
  snap: CoachSnapshot,
  serial: number,
  follow: typeof lastFollow,
  ctx?: { question: string; facts: PositionFacts; tier?: 'tile' | 'chat' },
): Promise<void> {
  if (serial !== answerSerial) return;
  const st = useCoach.getState();
  const draft = plan.directText ?? render(plan.lineId, snap.mode, { ...plan.slots, name: snap.playerName });
  const followUp: FollowUpView | null =
    plan.followUp === 'show-me'
      ? { label: 'Show me' }
      : plan.followUp === 'another-idea'
        ? { label: 'Another idea' }
        : null;
  lastFollow = followUp ? follow : null;
  lastDemo = plan.demo ?? null;
  // Close tiles once a real answer arrives so the coach card never collides with tiles in landscape or portrait.
  const keepTiles = plan.lineId === 'ask.other';
  useCoach.setState({ marks: plan.marks, followUp, canWatch: !!plan.demo, concept: plan.concept ?? null, tiles: keepTiles });
  if (draft) {
    let text = draft;
    if (ctx && snap.llm && isSetUp(snap.llm)) {
      abortLlm();
      const controller = new AbortController();
      llmAbort = controller;
      const tier = ctx.tier ?? 'tile';
      const reply = await askModel(buildLlmRequest(ctx.question, plan, draft, ctx.facts, snap.mode, tier), snap.llm, {
        mode: snap.mode,
        signal: controller.signal,
      });
      if (llmAbort === controller) llmAbort = null;
      if (serial !== answerSerial) return;
      if (reply?.say) {
        text = reply.say.replace(/\{name\}/gi, snap.playerName.trim()).replace(/\s{2,}/g, ' ').trim() || draft;
      }
    }
    if (ctx) {
      llmHistory.push({ q: ctx.question, a: text });
      if (llmHistory.length > 6) llmHistory.splice(0, llmHistory.length - 6);
    }
    if (plan.ask) hintQuestion = text;
    showLine(text, snap.mode, { persist: false, speak: snap.speak });
    return;
  }
  const keep = st.line ?? hintQuestion;
  if (plan.marks.length > 0 && keep) {
    clearTimers();
    ++speechSerial;
    useCoach.setState({ line: keep, phase: 'resting' });
    toResting(speechSerial, false);
    return;
  }
  useCoach.setState({ phase: st.tiles ? 'tilesOpen' : 'idle' });
}

async function answer(parsed: ParsedIntent, opts: { pressCount?: number; secret?: TacticSecret; question?: string | null } = {}): Promise<void> {
  const snap = presentSnapshot();
  if (!snap) return;
  const serial = ++answerSerial;
  abortLlm();
  clearTimers();
  speaker.stop();
  ++speechSerial;
  // the matched question in Ollie's own words while the answer is prepared (7.3); never the raw words
  if (opts.question) useCoach.setState({ phase: 'thinking', line: opts.question, lineKey: useCoach.getState().lineKey + 1, activeSentence: null });
  else useCoach.setState({ phase: 'thinking' });

  switch (parsed.intent) {
    case 'STOP':
      useCoach.getState().close();
      return;
    case 'UNDO':
      useCoach.getState().close();
      host?.takeBack();
      return;
    case 'NEW_GAME':
      // by voice a new game still needs the second tap on the shelf: only a finished game starts over
      useCoach.getState().close();
      host?.newGame();
      return;
    case 'REPEAT':
      if (lastSpoken) showLine(lastSpoken, snap.mode, { persist: false, speak: snap.speak });
      else useCoach.setState({ phase: 'idle' });
      return;
    default:
      break;
  }

  resetForPosition(snap.fen);
  const facts = await factsFor(snap);
  if (serial !== answerSerial) return;
  if (!facts) {
    useCoach.setState({ phase: useCoach.getState().tiles ? 'tilesOpen' : 'idle' });
    return;
  }

  const askedText = opts.question || parsed.text || parsed.intent.toLowerCase();
  let plan: CoachPlan;
  try {
    if (parsed.intent === 'HINT') {
      const next = nextHint(hint, facts, snap.mode, { oppName: snap.oppName, level: snap.level, secret: opts.secret });
      hint = next.state;
      plan = next.plan;
      await present(plan, snap, serial, { kind: 'hint', intent: parsed }, { question: askedText, facts });
      return;
    }
    if (parsed.intent === 'TAKE') takePresses = opts.pressCount ?? takePresses + 1;
    plan = planFor(parsed, {
      facts,
      mode: snap.mode,
      oppName: snap.oppName,
      level: snap.level,
      selected: snap.selected ?? undefined,
      lastMovedSquare: snap.lastMovedSquare ?? undefined,
      pressCount: parsed.intent === 'TAKE' ? takePresses : undefined,
    });
  } catch {
    useCoach.setState({ phase: useCoach.getState().tiles ? 'tilesOpen' : 'idle' });
    return;
  }
  if (parsed.intent === 'OTHER') {
    // When no language model is configured, open the tiles as fallback.
    if (!snap.llm || !isSetUp(snap.llm)) useCoach.setState({ tiles: true });
  }
  if (parsed.intent === 'EXPLAIN' && parsed.topic) {
    const demo = explainDemo(parsed.topic, facts.fen, facts.player, facts.motifs);
    if (demo) host?.startDemo(demo);
  }
  await present(plan, snap, serial, { kind: 'take', intent: parsed }, {
    question: askedText,
    facts,
    tier: parsed.intent === 'OTHER' ? 'chat' : 'tile',
  });
}

export const useCoach = create<CoachState>()((set, get) => ({
  phase: 'idle',
  tiles: false,
  line: null,
  concept: null,
  lineKey: 0,
  activeSentence: null,
  sentenceKey: 0,
  nodKey: 0,
  marks: [],
  followUp: null,
  canWatch: false,
  mic: 'off',

  askTap() {
    const snap = snapshot();
    if (snap?.present === false) return;
    if (!snap || !snap.inGame) {
      host?.greet();
      return;
    }
    const st = get();
    if (st.tiles || st.phase === 'tilesOpen') {
      get().close();
      return;
    }
    ++answerSerial;
    clearTimers();
    speaker.stop();
    ++speechSerial;
    const text = render(st.mic === 'ready' ? 'ask.tiles.mic' : 'ask.tiles', snap.mode, {});
    set({ phase: 'tilesOpen', tiles: true, followUp: null, concept: null, line: text, lineKey: st.lineKey + 1, activeSentence: null });
  },

  stop() {
    get().close();
  },

  tile(id) {
    const snap = presentSnapshot();
    if (!snap) return;
    void answer(intentForTile(id, snap.mode));
  },

  hear(alternatives) {
    const snap = presentSnapshot();
    if (!snap || !snap.inGame) return;
    const parsed = parseAlternatives(alternatives, snap.mode);
    const question =
      snap.mode === 'kid'
        ? questionFor(parsed, snap.mode, {
            piece: snap.selected ? pieceAt(snap.fen, snap.selected) : undefined,
            oppName: snap.oppName,
            level: snap.level,
          })
        : null;
    void answer(parsed, { question });
  },

  ask(text) {
    const snap = presentSnapshot();
    if (!snap || !snap.inGame || !text.trim()) return;
    const parsed = parseAlternatives([text], snap.mode);
    void answer(parsed, { question: text.trim() });
  },

  showMe() {
    const follow = lastFollow;
    if (!follow) return;
    set({ followUp: null });
    if (follow.kind === 'take') void answer(follow.intent, { pressCount: 2 });
    else void answer(follow.intent);
  },

  watch() {
    const snap = snapshot();
    if (!lastDemo || !snap) return;
    host?.startDemo({
      fen: snap.fen,
      uci: '',
      lineId: '',
      slots: {},
      durationMs: lastDemo.durationMs,
      steps: lastDemo.steps,
    });
  },

  speakCurrent() {
    const st = get();
    const snap = snapshot();
    if (!st.line) return;
    unlockSpeech();
    clearTimers();
    speaker.stop();
    ++speechSerial;
    speakNow(st.line, snap?.mode ?? 'kid', st.lineKey, false);
  },

  say(text, opts = {}) {
    const snap = snapshot();
    if (snap?.present === false) return;
    const mode: Mode = snap?.mode ?? 'kid';
    ++answerSerial;
    lastDemo = opts.demo ?? null;
    set({
      marks: opts.marks ?? [],
      concept: opts.concept ?? null,
      followUp: null,
      canWatch: !!opts.demo,
      ...(opts.keepTiles ? {} : { tiles: false }),
    });
    const shouldSpeak = opts.unprompted ? false : (snap?.speak ?? false);
    showLine(text, mode, { persist: !!opts.persist, speak: shouldSpeak });
  },

  setMarks(marks) {
    set({ marks });
  },

  touch() {
    const st = get();
    if (st.phase === 'idle' && !st.line && st.marks.length === 0 && !st.tiles) return;
    // Keep suggested move arrows visible while the player picks up a piece to make the move!
    if (st.marks.some((m) => m.type === 'arrow-idea')) {
      if (st.tiles) set({ tiles: false });
      return;
    }
    get().close();
  },

  boardTap() {
    const st = get();
    if (st.phase === 'tilesOpen') get().close();
    else if (st.tiles) set({ tiles: false });
  },

  tacticHint(secret) {
    const snap = snapshot();
    if (!snap) return;
    void answer({ intent: 'HINT', text: 'hint' }, { secret });
  },

  nod() {
    if (snapshot()?.present === false) return;
    set((s) => ({ nodKey: s.nodKey + 1 }));
    playSound('nod');
  },

  close() {
    ++answerSerial;
    ++speechSerial;
    abortLlm();
    clearTimers();
    pendingSpeech = null;
    speaker.stop();
    lastFollow = null;
    lastDemo = null;
    set({ phase: 'idle', tiles: false, line: null, concept: null, activeSentence: null, marks: [], followUp: null, canWatch: false });
  },
}));

/** The piece letter on a square of a FEN, for "Is my knight safe?". */
function pieceAt(fen: string, sq: Square): PieceSymbol | undefined {
  return tryLoad(fen)?.get(sq)?.type;
}

/** For tests: forget the ladder, the press counts and the last line (a new session). */
export function resetCoachSession(): void {
  abortLlm();
  hint = undefined;
  hintQuestion = null;
  takeKey = '';
  takePresses = 0;
  lastFollow = null;
  lastDemo = null;
  lastSpoken = null;
  llmHistory = [];
}
