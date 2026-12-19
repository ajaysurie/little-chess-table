// The table's game (DESIGN.md 9.3): one machine for the live game, the look-closer nudge, the opponent's
// turn, secrets, the end of a game, practice and the two modes. Chess facts come from src/chess and the
// engines; words come from Ollie (coachStore); the board and the rail only read this store.
import { create } from 'zustand';
import { playSound, setVolume } from '../audio/sound';
import { playedSecrets, availableSecrets, secretsReducer, SECRETS_START, SECRET_TITLE } from './secrets';
import type { SecretHit, SecretShow, SecretsState } from './secrets';
import { checkNudge, nudgeAllowed, nudgeLimitsAfter, NUDGE_LIMITS_START } from './nudge';
import type { Nudge, NudgeLimits } from './nudge';
import {
  capturedPiles,
  currentFen,
  dropPlies,
  fromSaved,
  legalTargets as targetsOf,
  needsPromotion,
  newRecord,
  playOn,
  positionStatus,
  takeBackCount,
  toSaved,
  turnOf,
} from './history';
import type { GameRecord, GameResult, Opponent, PieceCode, Ply } from './history';
import { SIDE_NAME } from './tableTalk';
import { createSaver, loadSaved, defaultSettings } from './persistence';
import type { Level, ModeKey, Saved, Settings } from './persistence';
import { START_FEN, isPlayableFen, kingSquare, opposite, parseUci, squareAt, tryLoad, uciOf, fileIndex, rankIndex } from '../chess/rules';
import type { Color, PieceSymbol, SecretKind, Square } from '../chess/types';
import { PIECE_NAME } from '../chess/types';
import { classifyMoveConcept } from '../chess/concepts';
import { lookupOpening } from '../chess/openings';
import {
  getOpeningLesson,
  lessonStepSquares,
  playerStepCount,
  playerStepNumber,
  remainingLessonMoves,
} from '../chess/openingLessons';
import type { OpeningLessonId } from '../chess/openingLessons';
import { kidOpeningLine, openingFamily, openingIdea } from '../data/opening-ideas';
import { mulberry32 } from '../chess/rng';
import type { Rng } from '../chess/rng';
import { enginesIfStarted, whenEngines, within } from '../engine/appEngines';
import { bestScore, playerScore } from '../engine/analyst';
import { chooseOpponentMove, newGiftState, pace, recordOpponentMove } from '../engine/opponent/opponent';
import type { GiftState } from '../engine/opponent/opponent';
import { LEVELS, toLevel } from '../engine/opponent/levels';
import { coachSpeaker, useCoach } from '../coach/coachStore';
import { renderLine } from '../coach/lines';
import { demoScript, sequenceDemo } from '../coach/demos';
import type { DemoScript } from '../coach/demos';
import type { Mark } from '../coach/types';
import { motionPrefs } from '../board/motion';
import type { PromotionPiece } from '../board/types';
import { addToPool, buildSet, normalizeRecord, recordResult } from '../practice/progress';
import { checkAnswer, helpMove, attackerLine, practiceLines, refutation } from '../practice/check';
import type { PracticePosition } from '../practice/types';
import type { PracticeRecord } from '../practice/types';

export type Machine = 'setup' | 'playerTurn' | 'checkingMove' | 'nudgeOpen' | 'opponentTurn' | 'friendTurn' | 'gameOver' | 'practice' | 'demo';

export interface BadgeView {
  key: number;
  title: string;
  kicker: string;
  tuck: boolean;
  secret: SecretKind | null;
  fen: string;
  uci: string;
}

export interface NudgeView {
  n: Nudge;
  phase: 'asking' | 'showing';
}

export interface PracticeView {
  positions: PracticePosition[];
  index: number;
  filled: number;
  tries: number;
  helped: boolean;
  fen: string;
  phase: 'waiting' | 'feedback' | 'done';
  firstRightSaid: boolean;
  /** the live game to come back to */
  back: { machine: Machine };
}

export interface BestMoveHighlight {
  fenBefore: string;
  uci: string;
  chip: string;
  term: string;
  line: string;
  marks: Mark[];
  priority: number;
}

export interface GameState {
  saved: Saved;
  mode: ModeKey;
  level: Level;
  settings: Settings;
  record: GameRecord | null;
  machine: Machine;
  /** the state a demo returns to */
  beforeDemo: Machine | null;
  selected: Square | null;
  promotion: { from: Square; to: Square } | null;
  result: GameResult | null;
  wobble: { square: Square; key: number } | null;
  tipped: Square | null;
  sparkle: { key: number; squares: Square[] } | null;
  nudge: NudgeView | null;
  nudgeLimits: NudgeLimits;
  lastOpponentMove?: string;
  badge: BadgeView | null;
  faceDown: SecretKind | null;
  secretsGlintKey: number;
  secrets: SecretsState;
  bestMove: BestMoveHighlight | null;
  demo: DemoScript | null;
  trayOpen: boolean;
  pickerOpen: boolean;
  cornerOpen: boolean;
  practice: PracticeView | null;
  ladderOffer: Level | null;
  /** who the next game is against, chosen on the start card */
  nextOpponent: Opponent;
  viewPly: number | null;
  whisper: { share: number; score: string } | null;
  engineReady: boolean;
  thinking: boolean;
  scripted: string[];
  seed: number;

  // actions
  chooseOpponent(opponent: Opponent): void;
  chooseSide(side: Color): void;
  startOpeningLesson(id: OpeningLessonId): void;
  select(square: Square | null): void;
  move(from: Square, to: Square): void;
  promote(piece: PromotionPiece | null): void;
  takeBack(): void;
  newGame(): void;
  nudgeRetry(): void;
  nudgeAnyway(): void;
  nudgeShow(): void;
  badgeTap(): void;
  badgeTucked(): void;
  faceDownTap(): void;
  endDemo(): void;
  openTray(open: boolean): void;
  replaySecret(kind: SecretKind): void;
  replayBestMove(): void;
  togglePicker(): void;
  pickLevel(level: Level): void;
  setCorner(open: boolean): void;
  setMode(mode: ModeKey): void;
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;
  setPlayerName(name: string): void;
  updateSaved(patch: (s: Saved) => Saved): void;
  togglePractice(): void;
  practiceMore(): void;
  practiceSafe(safe: boolean): void;
  viewMove(ply: number | null): void;
  loadFen(fen: string, playerColour?: Color): boolean;
  setLevel(level: number): void;
  setSeed(seed: number): void;
  scriptOpponent(moves: string[]): void;
  /** at startup: the unfinished game of the current mode, or the greeting */
  restore(): void;
}

const NUDGE_SHOW_MS = 6000;
const CHECK_BUDGET_MS = 900;

let rng: Rng = mulberry32(Date.now() >>> 0);
let serial = 0; // bumps on any reset: late async results for an older game are dropped
let fxKey = 1;
let giftState: GiftState = newGiftState();
let nudgeTimer: ReturnType<typeof setTimeout> | null = null;
let practiceTimer: ReturnType<typeof setTimeout> | null = null;
/** what happened this game, for the one good moment at the end (8.6) */
let moments = { secret: false, took: false, fixed: false, castled: false, fixedPiece: '' };
let pendingSecretEvent: { by: 'player' | 'opponent'; fenBefore: string; move: string; played: SecretHit[] } | null = null;
let retriedThisTurn = false;
let usedHintForMove = false;
let hintsUsedThisGame = 0;
let playerMovesThisGame = 0;
let praiseCooldown = 0;
let unassistedPraiseCooldown = 0;
let announcedOpenings = new Set<string>();
let activeLesson: { id: OpeningLessonId; plyIndex: number } | null = null;
let lastPracticeFens: string[] = [];
const saver = createSaver();

const PRAISE_CONCEPTS = new Set([
  'fork',
  'pin',
  'skewer',
  'discovered-attack',
  'win-piece',
  'castle',
  'chase-queen',
  'connect-rooks',
]);

/**
 * True when a win was earned mostly independently (at most 2 hints, or <= 25% of player moves).
 * Only independent wins advance the adaptive level-up ladder.
 */
export function isIndependentWin(hintsUsed: number, playerMoves: number): boolean {
  if (playerMoves <= 0) return hintsUsed === 0;
  return hintsUsed <= Math.max(2, Math.floor(playerMoves * 0.25));
}

/** writes the saved value now (the page is being hidden) */
export function flushSaved(): void {
  saver.flush();
}

/** Who the live game is against, or the next one on the start card. */
export function opponentOf(st: Pick<GameState, 'record' | 'nextOpponent'>): Opponent {
  return st.record?.opponent ?? st.nextOpponent;
}

function ollieAtTable(st: Pick<GameState, 'record' | 'nextOpponent' | 'settings'>): boolean {
  return opponentOf(st) === 'friend' ? st.settings.ollieWithFriend : st.settings.ollie;
}

/** Ollie is coaching. Practice is his lesson, so he is always there for it. */
export function ollieOn(st: Pick<GameState, 'record' | 'nextOpponent' | 'settings' | 'practice'>): boolean {
  return !!st.practice || ollieAtTable(st);
}

function isPersonsTurn(machine: Machine): boolean {
  return machine === 'playerTurn' || machine === 'friendTurn';
}

/** The side whose pieces can be touched: the friend's on their turn, else the near side's. */
export function handOf(st: GameState): Color {
  const near = st.record?.playerColour ?? 'w';
  const machine = st.machine === 'demo' ? st.beforeDemo : st.machine;
  return machine === 'friendTurn' ? opposite(near) : near;
}

const fenOf = (s: Pick<GameState, 'record'>): string => (s.record ? currentFen(s.record) : START_FEN);

function oppName(level: Level): string {
  return LEVELS[level].name;
}

function profileOf(saved: Saved, mode: ModeKey) {
  return saved.profiles[mode];
}

function clearNudgeTimer(): void {
  if (nudgeTimer) clearTimeout(nudgeTimer);
  nudgeTimer = null;
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function render(id: string, slots: Record<string, string | undefined> = {}): string | null {
  const st = useGame.getState();
  try {
    return renderLine(id, st.mode, { name: st.saved.playerName, ...slots });
  } catch {
    return null;
  }
}

function say(id: string, slots: Record<string, string | undefined> = {}, opts: { marks?: Mark[]; persist?: boolean } = {}): void {
  const text = render(id, slots);
  if (text) useCoach.getState().say(text, opts);
}

/** squares around a king that are on the board */
function around(sq: Square): Square[] {
  const out: Square[] = [];
  for (let df = -1; df <= 1; df++)
    for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      const s = squareAt(fileIndex(sq) + df, rankIndex(sq) + dr);
      if (s) out.push(s);
    }
  return out;
}

export const useGame = create<GameState>()((set, get) => {
  /** writes the saved value (at most once a second) */
  const persist = (saved: Saved): void => {
    set({ saved });
    saver.save(saved);
  };

  /** saves the live game into the current mode's profile */
  const saveGame = (): void => {
    const st = get();
    const saved = structuredClone(st.saved);
    const prof = profileOf(saved, st.mode);
    if (st.record && !st.result) {
      prof.game = toSaved(st.record, {
        gift: { lastGiftPly: null, movesSinceGift: giftState.movesSinceGift },
        hintsUsed: hintsUsedThisGame,
        playerMoves: playerMovesThisGame,
      });
    } else delete prof.game;
    prof.level = st.level;
    saved.secrets = st.secrets.records;
    persist(saved);
  };

  const engines = () => enginesIfStarted();

  const showLessonPrompt = (fen: string): void => {
    if (!activeLesson) return;
    const lesson = getOpeningLesson(activeLesson.id);
    if (!lesson) {
      activeLesson = null;
      return;
    }
    const step = lesson.moves[activeLesson.plyIndex];
    const sq = lessonStepSquares(lesson, activeLesson.plyIndex);
    if (!step || !sq) {
      activeLesson = null;
      return;
    }
    const st = get();
    const num = playerStepNumber(lesson, activeLesson.plyIndex);
    const total = playerStepCount(lesson);
    const line = st.mode === 'grownup' ? (step.grownupLine ?? step.kidLine ?? `Play ${step.san}.`) : (step.kidLine ?? `Play ${step.san}.`);
    const demo = sequenceDemo(fen, remainingLessonMoves(lesson, activeLesson.plyIndex, 3), lesson.side, 3);
    useCoach.getState().say(line, {
      marks: [{ type: 'arrow-idea', from: sq.from, to: sq.to }],
      concept: {
        chip: `${lesson.name} · ${num}/${total}`,
        term: lesson.name.toLowerCase(),
        detail: step.grownupLine,
      },
      demo,
      persist: true,
      unprompted: true,
    });
  };

  /** entering the player's turn: start the facts search, check available secrets, guide openings */
  const enterPlayerTurn = (opts: { afterOpponent?: { fenBefore: string; uci: string } } = {}): void => {
    const st = get();
    if (!st.record) return;
    const fen = currentFen(st.record);
    set({ machine: 'playerTurn', nudgeLimits: { ...st.nudgeLimits, shownThisTurn: 0 }, thinking: false });
    retriedThisTurn = false;
    if (st.mode === 'grownup' && st.settings.whisperBar) void updateWhisper(fen);
    if (!ollieOn(st)) return;
    const my = serial;
    const e = engines();
    const factsP = e ? e.analystApi.analyse(fen, 'facts') : Promise.resolve(null);

    if (activeLesson) {
      showLessonPrompt(fen);
    }

    void factsP.then((facts) => {
      if (my !== serial) return;
      const nowSt = get();
      if (nowSt.mode === 'kid' && !activeLesson) {
        const available = availableSecrets(fen, facts?.lines, st.record!.playerColour);
        const played: SecretHit[] = opts.afterOpponent
          ? playedSecrets(opts.afterOpponent.fenBefore, opts.afterOpponent.uci, 'opponent')
          : [];
        showSecret({
          by: opts.afterOpponent ? 'opponent' : 'player',
          fenBefore: opts.afterOpponent?.fenBefore ?? fen,
          move: opts.afterOpponent?.uci ?? '',
          played,
          available,
        });
      }
      // Periodic opening tip during regular games (moves 1-6): quietly introduce newly reached openings + plan.
      const plyCount = nowSt.record?.plies.length ?? 0;
      if (
        !activeLesson &&
        !nowSt.practice &&
        nowSt.machine === 'playerTurn' &&
        !nowSt.badge &&
        plyCount >= 2 &&
        plyCount <= 12 &&
        useCoach.getState().phase === 'idle'
      ) {
        const op = lookupOpening(fen);
        if (op) {
          const fam = openingFamily(op.name);
          const isGeneric = /^(?:King's Pawn Game|Queen's Pawn Game|Uncommon Opening|Irregular)$/i.test(fam);
          if (!isGeneric && !announcedOpenings.has(fam)) {
            announcedOpenings.add(fam);
            const curatedKid = kidOpeningLine(op.name);
            const idea = openingIdea(op.name);
            const text =
              nowSt.mode === 'grownup'
                ? `${op.name} (${op.eco}). ${idea ?? 'Develop smoothly and fight for the center.'}`
                : (curatedKid ?? `${fam}! Develop your pieces and fight for the center.`);
            const pv = facts?.lines[0]?.pv;
            const demo = pv && pv.length > 0 ? sequenceDemo(fen, pv, nowSt.record!.playerColour, 3) : null;
            useCoach.getState().say(text, {
              concept: { chip: fam, term: fam.toLowerCase(), detail: `${op.name} (${op.eco})${idea ? ` — ${idea}` : ''}` },
              demo,
              unprompted: true,
            });
          }
        }
      }
    });
  };

  const updateWhisper = async (fen: string): Promise<void> => {
    const e = engines();
    if (!e) return;
    const my = serial;
    const r = await e.analystApi.analyse(fen, 'deep');
    const st = get();
    if (my !== serial || !r || !st.record || !r.lines[0]) return;
    const line = r.lines[0];
    const mover = turnOf(fen);
    const player = st.record.playerColour;
    let share = 0.5;
    if (line.wdl) share = (line.wdl[0] + line.wdl[1] / 2) / 1000;
    if (mover !== player) share = 1 - share;
    const cp = mover === player ? line.scoreCp : -line.scoreCp;
    const score = Math.abs(cp) >= 9000 ? (cp > 0 ? '+M' : '-M') : `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(1)}`;
    set({ whisper: { share, score } });
  };

  const showSecret = (event: { by: 'player' | 'opponent'; fenBefore: string; move: string; played: SecretHit[]; available?: SecretHit[] }): void => {
    const st = get();
    if (st.mode !== 'kid' || st.practice || !ollieOn(st)) return;
    const { state, show } = secretsReducer(st.secrets, { ...event, nudgeOpen: st.machine === 'nudgeOpen' });
    if (show.waitForNudge) {
      pendingSecretEvent = { by: event.by, fenBefore: event.fenBefore, move: event.move, played: event.played };
      return;
    }
    set({ secrets: state });
    applyShow(show, event);
    if (state !== st.secrets) saveGame();
  };

  const applyShow = (show: SecretShow, event: { fenBefore: string; move: string; by: 'player' | 'opponent' }): void => {
    if (show.kind === 'none') return;
    if (show.kind === 'glint') {
      set((s) => ({ secretsGlintKey: s.secretsGlintKey + 1 }));
      return;
    }
    if (show.kind === 'facedown') {
      set({ faceDown: show.secret ?? null });
      return;
    }
    const secret = show.secret ?? null;
    const title = show.kind === 'pawn-close' ? 'A pawn is almost there' : secret ? SECRET_TITLE[secret] : 'Secret move';
    const motifMove = show.motif?.move.uci ?? event.move;
    const fen = event.move ? event.fenBefore : currentFen(get().record ?? newRecord(START_FEN, 'w', 0));
    set({ badge: { key: fxKey++, title, kicker: 'Secret move', tuck: false, secret, fen, uci: motifMove } });
    if (show.chime) {
      playSound('chime');
      moments.secret = true;
      const to = show.motif?.move.to;
      if (to) set({ sparkle: { key: fxKey++, squares: [to] } });
    }
    if (show.lineId) say(show.lineId, show.slots);
  };

  /** the game ended in this position */
  const finish = (result: GameResult): void => {
    const st = get();
    if (!st.record) return;
    const fen = currentFen(st.record);
    const chess = tryLoad(fen);
    set({ machine: 'gameOver', result, thinking: false });
    useCoach.getState().close();
    const prof = structuredClone(st.saved);
    const ladder = profileOf(prof, st.mode).ladder;
    const friend = st.record.opponent === 'friend';
    let marks: Mark[] = [];
    let line: string | null = null;
    if (result.kind === 'checkmate' && chess) {
      const loser = turnOf(fen);
      const k = kingSquare(chess, loser);
      set({ tipped: k });
      playSound('tip');
      if (friend) {
        playSound('win');
        if (k) set({ sparkle: { key: fxKey++, squares: [k, ...around(k)].slice(0, 6) } });
        line = render('game.friendWin', { side: SIDE_NAME[opposite(loser)] });
      } else if (result.winner === 'player') {
        playSound('win');
        if (k) set({ sparkle: { key: fxKey++, squares: [k, ...around(k)].slice(0, 6) } });
        const independent = isIndependentWin(hintsUsedThisGame, playerMovesThisGame);
        line = render('game.win');
        if (independent) {
          ladder.winsInRow += 1;
          ladder.lossesInRow = 0;
          if (hintsUsedThisGame === 0 && playerMovesThisGame >= 5 && line) {
            line = `${line} You played that all on your own!`;
          }
        } else if (line) {
          line = `${line} Next game, try a few more moves on your own — you are getting the hang of it!`;
        }
      } else {
        playSound('end');
        line = render('game.loss');
        ladder.lossesInRow += 1;
        ladder.winsInRow = 0;
      }
    } else {
      playSound('end');
      if (result.kind === 'stalemate' && chess) {
        const k = kingSquare(chess, turnOf(fen));
        if (k) marks = around(k).filter((s) => !chess.get(s)).slice(0, 8).map((square) => ({ type: 'unsafe' as const, square }));
        line = render('game.stalemate');
      } else line = render('game.draw');
    }
    if (st.mode === 'kid' && !friend) {
      const m = moments.secret
        ? render('moment.secret')
        : moments.took
          ? render('moment.took')
          : moments.fixed
            ? render('moment.fixed', { piece: moments.fixedPiece || 'piece' })
            : moments.castled
              ? render('moment.castled')
              : render('moment.none');
      if (m && line) line = `${line} ${m}`;
    }
    if (line) useCoach.getState().say(line, { marks, persist: true });
    delete profileOf(prof, st.mode).game;
    persist(prof);
  };

  /** after any move: check, sounds, the end of the game */
  const afterMove = (rec: GameRecord): GameResult | null => {
    const status = positionStatus(currentFen(rec));
    if (status.check) playSound('knock');
    if (!status.result) return null;
    if (status.result === 'checkmate') return { kind: 'checkmate', winner: status.turn === rec.playerColour ? 'opponent' : 'player' };
    return { kind: status.result };
  };

  /** the other side's move stands */
  const commitOpponentMove = (record: GameRecord, ply: Ply): void => {
    set({ record, lastOpponentMove: ply.uci, thinking: false, faceDown: null });
    const end = afterMove(record);
    if (end) {
      finish(end);
      return;
    }
    saveGame();
    enterPlayerTurn({ afterOpponent: { fenBefore: ply.fenBefore, uci: ply.uci } });
  };

  /** the other side is to move: a friend touches the board, the computer thinks */
  const opponentTurn = async (): Promise<void> => {
    const st = get();
    if (!st.record) return;
    const my = ++serial;
    const fen = currentFen(st.record);
    if (st.record.opponent === 'friend') {
      set({ machine: 'friendTurn', thinking: false, selected: null });
      if (st.mode === 'grownup' && st.settings.whisperBar) void updateWhisper(fen);
      return;
    }
    set({ machine: 'opponentTurn', thinking: true, selected: null });
    const started = Date.now();
    const e = await within(whenEngines(), 50);
    const lvl = st.level;
    let scripted = get().scripted;
    let lessonReply = false;
    if (activeLesson) {
      const lesson = getOpeningLesson(activeLesson.id);
      const step = lesson?.moves[activeLesson.plyIndex];
      if (lesson && step && scripted.length === 0) {
        scripted = [step.uci];
        lessonReply = true;
      }
    }
    const result = await chooseOpponentMove({
      fen,
      level: lvl,
      rng,
      giftState,
      keepItClose: st.settings.keepItClose,
      playerColour: st.record.playerColour,
      opponentWorker: e?.opponent ?? null,
      scripted,
    });
    if (my !== serial || !result) return;
    const pause = motionPrefs.fast ? 0 : lessonReply ? 450 : pace(lvl, rng);
    const left = pause - (Date.now() - started);
    if (left > 0) await wait(left);
    if (my !== serial) return;
    const cur = get();
    if (!cur.record || currentFen(cur.record) !== fen) return;
    const played = playOn(cur.record, result.uci, result.gift);
    if (!played) return;
    if (result.source === 'scripted' && !lessonReply) set({ scripted: cur.scripted.slice(1) });
    if (lessonReply && activeLesson) {
      const lesson = getOpeningLesson(activeLesson.id);
      activeLesson = { id: activeLesson.id, plyIndex: activeLesson.plyIndex + 1 };
      if (lesson && activeLesson.plyIndex >= lesson.moves.length) {
        activeLesson = null;
        const summary = cur.mode === 'grownup' ? lesson.grownupSummary : lesson.kidSummary;
        useCoach.getState().say(summary, {
          concept: { chip: lesson.name, term: lesson.name.toLowerCase(), detail: lesson.grownupSummary },
          unprompted: true,
        });
      }
    }
    giftState = recordOpponentMove(giftState, result.gift);
    commitOpponentMove(played.record, played.ply);
  };

  /** whoever is to move in the live position gets the turn */
  const resumeTurn = (): void => {
    const rec = get().record;
    if (!rec) return;
    if (turnOf(currentFen(rec)) === rec.playerColour) enterPlayerTurn();
    else void opponentTurn();
  };

  /** the player's move stands: secrets, concept stamps, adaptive tracking, best-move highlight, then the opponent */
  const commitPlayerMove = (ply: Ply, scores?: { bestBefore: number; after: number }): void => {
    const st = get();
    if (!st.record) return;
    set({ nudgeLimits: nudgeLimitsAfter(st.nudgeLimits, 'committed') });
    if (ply.castled) moments.castled = true;

    let inLesson = false;
    let lessonMessage: { text: string; chip: string; term: string; detail?: string } | null = null;
    if (activeLesson) {
      const lesson = getOpeningLesson(activeLesson.id);
      const expected = lesson?.moves[activeLesson.plyIndex];
      if (lesson && expected) {
        inLesson = true;
        if (ply.uci === expected.uci) {
          activeLesson = { id: activeLesson.id, plyIndex: activeLesson.plyIndex + 1 };
          if (activeLesson.plyIndex >= lesson.moves.length) {
            activeLesson = null;
            announcedOpenings.add(lesson.name);
            lessonMessage = {
              text: st.mode === 'grownup' ? lesson.grownupSummary : lesson.kidSummary,
              chip: lesson.name,
              term: lesson.name.toLowerCase(),
              detail: lesson.grownupSummary,
            };
          }
        } else {
          activeLesson = null;
          lessonMessage = {
            text: `Nice move! That steps outside the ${lesson.name}, so let's play on from here.`,
            chip: lesson.name,
            term: lesson.name.toLowerCase(),
          };
        }
      } else {
        activeLesson = null;
      }
    }

    if (!inLesson) {
      playerMovesThisGame += 1;
      if (usedHintForMove) hintsUsedThisGame += 1;
    }

    const engineGood = !scores || scores.after >= scores.bestBefore - 100;
    const concept = ollieOn(st) ? classifyMoveConcept(ply.fenBefore, ply.uci, { engineConfirmed: engineGood }) : null;
    const wasUnassisted = !usedHintForMove && !inLesson;
    if (concept && engineGood) {
      if (concept.priority >= 60 && (!st.bestMove || concept.priority > st.bestMove.priority)) {
        set({
          bestMove: {
            fenBefore: ply.fenBefore,
            uci: ply.uci,
            chip: concept.chip,
            term: concept.term,
            line: st.mode === 'grownup' ? concept.grownupLine : concept.kidLine,
            marks: concept.marks,
            priority: concept.priority,
          },
        });
      }
      if (wasUnassisted && concept.stamp) {
        const saved = structuredClone(get().saved);
        const existing = saved.stamps[concept.stamp];
        const isNew = !existing;
        saved.stamps[concept.stamp] = {
          fen: ply.fenBefore,
          uci: ply.uci,
          count: (existing?.count ?? 0) + 1,
        };
        persist(saved);
        if (isNew) {
          set((s) => ({ secretsGlintKey: s.secretsGlintKey + 1 }));
          useCoach.getState().nod();
        }
      }
    }

    let badgeBefore = get().badge;
    if (st.mode === 'kid' && !inLesson) {
      showSecret({ by: 'player', fenBefore: ply.fenBefore, move: ply.uci, played: playedSecrets(ply.fenBefore, ply.uci, 'player', scores) });
    }
    const secretShownNow = get().badge !== badgeBefore;

    if (lessonMessage) {
      useCoach.getState().say(lessonMessage.text, {
        concept: { chip: lessonMessage.chip, term: lessonMessage.term, detail: lessonMessage.detail },
        unprompted: true,
      });
    } else if (wasUnassisted && concept && engineGood && PRAISE_CONCEPTS.has(concept.id) && !secretShownNow) {
      if (unassistedPraiseCooldown > 0) {
        unassistedPraiseCooldown--;
      } else {
        unassistedPraiseCooldown = 3;
        const praiseLine =
          concept.id === 'castle'
            ? 'Nice castling on your own! Your king is tucked safely away.'
            : concept.id === 'fork'
              ? 'Great fork on your own! You attacked two pieces at once.'
              : concept.id === 'win-piece'
                ? `Nice catch! You spotted that free ${concept.chip.replace(/^Win the /i, '').toLowerCase()} on your own.`
                : `Great ${concept.chip.toLowerCase()} on your own!`;
        useCoach.getState().say(praiseLine, {
          concept: { chip: concept.chip, term: concept.term, detail: concept.grownupLine },
          unprompted: true,
        });
      }
    } else if (unassistedPraiseCooldown > 0 && !inLesson) {
      unassistedPraiseCooldown--;
    }

    usedHintForMove = false;
    saveGame();
    const end = afterMove(st.record);
    if (end) {
      finish(end);
      return;
    }
    void opponentTurn();
  };

  /** checkingMove (8.1): at most 900 ms, then a nudge or the opponent */
  const checkMove = async (ply: Ply): Promise<void> => {
    const st = get();
    if (!st.record) return;
    // Guided book move during an opening lesson: commit right away without triggering a blunder nudge
    if (activeLesson) {
      const expected = getOpeningLesson(activeLesson.id)?.moves[activeLesson.plyIndex];
      if (expected && ply.uci === expected.uci) {
        commitPlayerMove(ply);
        return;
      }
    }
    if (!ollieOn(st)) {
      commitPlayerMove(ply);
      return;
    }
    const my = serial;
    set({ machine: 'checkingMove' });
    const e = engines();
    const player = st.record.playerColour;
    let bestP0: number | undefined;
    let quickP1: number | undefined;
    let quickBest: string | undefined;
    if (e) {
      const t0 = Date.now();
      const facts = await within(e.analystApi.pending(ply.fenBefore, 'facts') ?? e.analystApi.analyse(ply.fenBefore, 'facts'), CHECK_BUDGET_MS);
      const quick = await within(e.analystApi.analyse(ply.fenAfter, 'quick'), Math.max(0, CHECK_BUDGET_MS - (Date.now() - t0)));
      const b = playerScore(facts, player);
      if (b !== null) bestP0 = b;
      const q = bestScore(quick);
      if (q !== null) quickP1 = q;
      quickBest = quick?.lines[0]?.uci;
    }
    if (my !== serial) return;
    const cur = get();
    let n: Nudge | null = null;
    try {
      n = checkNudge({
        fenBefore: ply.fenBefore,
        uci: ply.uci,
        player,
        bestScoreP0: bestP0,
        quickScoreP1: quickP1,
        quickBestP1: quickBest,
        settings: { pawnsToo: cur.settings.nudgePawns, deeperTactics: cur.settings.deeperTactics },
        engineMissing: bestP0 === undefined || quickP1 === undefined,
      });
    } catch {
      n = null;
    }
    const gate = { enabled: cur.settings.nudge && ollieOn(cur), practice: false, demo: false, gameOver: false, limits: cur.nudgeLimits };
    if (n && nudgeAllowed(gate, n.type)) {
      openNudge(n);
      return;
    }
    // quiet praise: saved a piece, took a free piece, or a safe move after Try another square (7.1)
    const praise = retriedThisTurn || ply.captured !== undefined;
    if (ply.captured) moments.took = true;
    if (retriedThisTurn) {
      moments.fixed = true;
      moments.fixedPiece = PIECE_NAME[(tryLoad(ply.fenAfter)?.get(ply.to)?.type ?? 'p') as PieceSymbol];
    }
    if (praiseCooldown > 0) praiseCooldown--;
    else if (praise && cur.mode === 'kid') {
      useCoach.getState().nod();
      praiseCooldown = 2;
    }
    const after = quickP1 !== undefined ? -quickP1 : undefined;
    commitPlayerMove(ply, bestP0 !== undefined && after !== undefined ? { bestBefore: bestP0, after } : undefined);
  };

  const openNudge = (n: Nudge): void => {
    const st = get();
    set({
      machine: 'nudgeOpen',
      nudge: { n, phase: 'asking' },
      nudgeLimits: nudgeLimitsAfter(st.nudgeLimits, 'shown'),
      wobble: n.victim ? { square: n.victim.square, key: fxKey++ } : null,
    });
    playSound('rock');
    say(n.lineId, n.slots as Record<string, string | undefined>, { persist: true });
    clearNudgeTimer();
    nudgeTimer = setTimeout(() => {
      const cur = get();
      if (cur.machine !== 'nudgeOpen' || cur.nudge?.n !== n) return;
      cur.nudgeShow();
      if (n.victim) set({ wobble: { square: n.victim.square, key: fxKey++ } });
      playSound('rock');
    }, NUDGE_SHOW_MS);
    if (st.mode === 'kid' && n.type === 'piece' && n.victim) {
      const pr = normalizeRecord(st.saved.practice) as PracticeRecord;
      const last = st.record?.plies[st.record.plies.length - 1];
      if (last) {
        const next = addToPool(pr, { fenBefore: last.fenBefore, move: last.uci, victim: n.victim.square });
        persist({ ...get().saved, practice: next as unknown as Saved['practice'] });
      }
    }
  };

  const undoNudgedMove = (): void => {
    const st = get();
    if (!st.record || st.machine !== 'nudgeOpen') return;
    clearNudgeTimer();
    retriedThisTurn = true;
    pendingSecretEvent = null;
    set({
      record: dropPlies(st.record, 1),
      nudge: null,
      wobble: null,
      nudgeLimits: nudgeLimitsAfter(st.nudgeLimits, 'retry'),
      machine: 'playerTurn',
    });
    useCoach.getState().close();
  };

  const resetBoardEffects = () => ({
    pickerOpen: false,
    trayOpen: false,
    selected: null,
    promotion: null,
    wobble: null,
    tipped: null,
    nudge: null,
    badge: null,
    faceDown: null,
    demo: null,
    result: null,
    bestMove: null,
    viewPly: null,
    whisper: null,
  });

  /** a fresh game from `fen` with the player on `colour` */
  const startGame = (fen: string, colour: Color, opponent: Opponent, lessonId?: OpeningLessonId): void => {
    serial++;
    clearNudgeTimer();
    giftState = newGiftState();
    moments = { secret: false, took: false, fixed: false, castled: false, fixedPiece: '' };
    pendingSecretEvent = null;
    praiseCooldown = 0;
    unassistedPraiseCooldown = 0;
    hintsUsedThisGame = 0;
    playerMovesThisGame = 0;
    announcedOpenings = new Set<string>();
    activeLesson = lessonId ? { id: lessonId, plyIndex: 0 } : null;
    const record = newRecord(fen, colour, get().seed, opponent);
    set({ ...resetBoardEffects(), record, lastOpponentMove: undefined, nudgeLimits: NUDGE_LIMITS_START, ladderOffer: null, nextOpponent: opponent, cornerOpen: false });
    useCoach.getState().close();
    void (async () => {
      const e = engines();
      if (e) await Promise.all([e.opponent.newGame(), e.analyst.newGame()]).catch(() => undefined);
    })();
    saveGame();
    resumeTurn();
  };

  /** Ollie was switched on or off mid-game: he greets, or leaves without holding anything up */
  const ollieSwitched = (): void => {
    const st = get();
    if (ollieAtTable(st)) {
      if (st.machine === 'setup') greet();
      return;
    }
    activeLesson = null;
    if (st.practice) return;
    set({ badge: null, faceDown: null });
    useCoach.getState().close();
    if (st.machine === 'nudgeOpen') st.nudgeAnyway();
  };

  const greet = (): void => {
    say(get().nextOpponent === 'friend' ? 'game.greet.friend' : 'game.greet', {}, { persist: true });
  };

  const showPractice = (p: PracticeView): void => {
    const pos = p.positions[p.index];
    if (!pos) return;
    set({ practice: { ...p, fen: pos.fen, phase: 'waiting', tries: 0, helped: false }, selected: null });
    const lines = practiceLines(pos);
    const text = lines.map((l) => render(l.lineId, l.slots)).filter(Boolean).join(' ');
    const marks: Mark[] = [];
    if (pos.type === 'save' && pos.piece) marks.push({ type: 'danger', square: pos.piece });
    if (pos.type === 'find-safe' && pos.piece) marks.push({ type: 'focus', square: pos.piece });
    if (pos.type === 'safe-or-not' && pos.shownMove) marks.push({ type: 'arrow-idea', from: pos.shownMove.from, to: pos.shownMove.to });
    if (text) useCoach.getState().say(text, { marks, persist: true });
  };

  const practiceRight = (): void => {
    const st = get();
    const p = st.practice;
    if (!p) return;
    const pos = p.positions[p.index];
    playSound('tok');
    useCoach.getState().nod();
    const filled = p.filled + 1;
    const pr = recordResult(normalizeRecord(st.saved.practice) as PracticeRecord, { position: pos, firstTry: p.tries === 0, help: p.helped });
    persist({ ...st.saved, practice: pr as unknown as Saved['practice'] });
    const marks: Mark[] = pos.piece ? [{ type: 'safe', square: pos.piece }] : [];
    if (!p.firstRightSaid) say('practice.right', {}, { marks, persist: true });
    else useCoach.getState().setMarks(marks);
    set({ practice: { ...p, filled, phase: 'feedback', firstRightSaid: true } });
    if (practiceTimer) clearTimeout(practiceTimer);
    practiceTimer = setTimeout(() => {
      const cur = get().practice;
      if (!cur) return;
      if (cur.index + 1 >= cur.positions.length) {
        set({ practice: { ...cur, phase: 'done' } });
        say('practice.done', {}, { persist: true });
        return;
      }
      showPractice({ ...cur, index: cur.index + 1 });
    }, 1200);
  };

  const practiceNotYet = (uci: string | null): void => {
    const p = get().practice;
    if (!p) return;
    const pos = p.positions[p.index];
    const tries = p.tries + 1;
    const marks: Mark[] = [];
    let id = uci ? 'practice.notyet.move' : 'practice.notyet.spot';
    if (uci) {
      const r = refutation(pos, uci);
      if (r) marks.push({ type: 'arrow-attack', from: r.from, to: r.to });
    }
    let helped = p.helped;
    if (tries >= 4) {
      const h = helpMove(pos);
      if (h) marks.splice(0, marks.length, { type: 'arrow-idea', from: h.from, to: h.to });
      helped = true;
    } else if (tries >= 2) {
      const a = attackerLine(pos, uci ?? undefined);
      if (a) marks.splice(0, marks.length, { type: 'arrow-attack', from: a.from, to: a.to });
      id = 'practice.help';
      helped = true;
    }
    set({ practice: { ...p, tries, helped, phase: 'feedback', fen: uci ? p.fen : pos.fen } });
    say(id, {}, { marks, persist: true });
    if (practiceTimer) clearTimeout(practiceTimer);
    practiceTimer = setTimeout(() => {
      const cur = get().practice;
      if (cur && cur.index === p.index) set({ practice: { ...cur, fen: pos.fen, phase: 'waiting' } });
    }, uci ? 1200 : 300);
  };

  const closePractice = (): void => {
    const st = get();
    if (!st.practice) return;
    if (practiceTimer) clearTimeout(practiceTimer);
    const back = st.practice.back.machine;
    set({ practice: null, machine: back, selected: null });
    useCoach.getState().close();
    if (back === 'opponentTurn' || back === 'friendTurn' || back === 'playerTurn') resumeTurn();
    else if (back === 'setup') greet();
  };

  const startPractice = (): void => {
    const st = get();
    if (practiceTimer) clearTimeout(practiceTimer);
    serial++;
    clearNudgeTimer();
    let back = st.practice?.back.machine ?? st.machine;
    if (back === 'nudgeOpen') {
      undoNudgedMove();
      back = 'playerTurn';
    }
    if (back === 'checkingMove' || back === 'opponentTurn') back = st.record && turnOf(currentFen(st.record)) === st.record.playerColour ? 'playerTurn' : 'opponentTurn';
    if (back === 'demo' || back === 'practice') back = st.beforeDemo ?? 'playerTurn';
    const pr = normalizeRecord(st.saved.practice) as PracticeRecord;
    const built = buildSet(pr, rng() * 1e9 >>> 0, lastPracticeFens);
    lastPracticeFens = built.positions.map((p) => p.fen);
    persist({ ...get().saved, practice: built.record as unknown as Saved['practice'] });
    set({ machine: 'practice', badge: null, faceDown: null, demo: null, thinking: false, selected: null, pickerOpen: false, trayOpen: false });
    useCoach.getState().close();
    showPractice({ positions: built.positions, index: 0, filled: 0, tries: 0, helped: false, fen: '', phase: 'waiting', firstRightSaid: false, back: { machine: back } });
  };

  const initialSaved = loadSaved();
  const initialMode = initialSaved.mode;
  const initialProfile = initialSaved.profiles[initialMode];

  return {
    saved: initialSaved,
    mode: initialMode,
    level: initialProfile.level,
    settings: { ...defaultSettings(initialMode), ...initialProfile.settings },
    record: null,
    machine: 'setup',
    beforeDemo: null,
    selected: null,
    promotion: null,
    result: null,
    wobble: null,
    tipped: null,
    sparkle: null,
    nudge: null,
    nudgeLimits: NUDGE_LIMITS_START,
    badge: null,
    faceDown: null,
    secretsGlintKey: 0,
    secrets: { ...SECRETS_START, records: initialSaved.secrets },
    bestMove: null,
    demo: null,
    trayOpen: false,
    pickerOpen: false,
    cornerOpen: false,
    practice: null,
    ladderOffer: null,
    nextOpponent: 'computer',
    viewPly: null,
    whisper: null,
    engineReady: false,
    thinking: false,
    scripted: [],
    seed: 0,

    chooseOpponent(opponent) {
      set({ nextOpponent: opponent });
      useCoach.getState().close();
      greet();
    },

    chooseSide(side) {
      startGame(START_FEN, side, get().nextOpponent);
    },

    startOpeningLesson(id) {
      const lesson = getOpeningLesson(id);
      if (!lesson) return;
      if (practiceTimer) clearTimeout(practiceTimer);
      set({ practice: null });
      startGame(START_FEN, lesson.side, 'computer', lesson.id);
    },

    select(square) {
      const st = get();
      if (st.machine === 'nudgeOpen') {
        // picking up a piece during a nudge means "Try another square"
        if (square) {
          undoNudgedMove();
          const next = get();
          if (next.record && tryLoad(currentFen(next.record))?.get(square)?.color === next.record.playerColour) {
            set({ selected: square });
          }
        }
        return;
      }
      if (st.badge && square) set({ badge: { ...st.badge, tuck: true } });
      if (st.viewPly !== null) set({ viewPly: null });
      useCoach.getState().touch();
      if (st.practice && square && st.practice.phase === 'waiting') {
        const pos = st.practice.positions[st.practice.index];
        if (pos.type === 'spot') {
          if (checkAnswer(pos, { kind: 'tap', square })) practiceRight();
          else practiceNotYet(null);
          return;
        }
      }
      if (st.selected !== square) set({ selected: square });
    },

    move(from, to) {
      const st = get();
      set({ selected: null });
      if (st.practice) {
        const p = st.practice;
        if (p.phase !== 'waiting') return;
        const pos = p.positions[p.index];
        if (pos.type === 'spot' || pos.type === 'safe-or-not') return;
        if (needsPromotion(p.fen, from, to)) return;
        const chess = tryLoad(p.fen);
        const m = chess?.moves({ verbose: true, square: from }).find((x) => x.to === to);
        if (!chess || !m) return;
        const uci = uciOf(m);
        chess.move({ from, to });
        set({ practice: { ...p, fen: chess.fen() } });
        if (checkAnswer(pos, { kind: 'move', uci })) practiceRight();
        else practiceNotYet(uci);
        return;
      }
      if (!isPersonsTurn(st.machine) || !st.record) return;
      const fen = currentFen(st.record);
      if (needsPromotion(fen, from, to)) {
        set({ promotion: { from, to } });
        return;
      }
      const chess = tryLoad(fen);
      const m = chess?.moves({ verbose: true, square: from }).find((x) => x.to === to);
      if (!m) return;
      get().badge && set({ badge: { ...get().badge!, tuck: true } });
      playerMove(uciOf(m));
    },

    promote(piece) {
      const st = get();
      const pr = st.promotion;
      set({ promotion: null });
      if (!pr || !piece) return;
      playerMove(`${pr.from}${pr.to}${piece}`);
    },

    takeBack() {
      const st = get();
      if (st.practice) return;
      if (st.machine === 'nudgeOpen') {
        undoNudgedMove();
        return;
      }
      if (!st.record) return;
      let n = takeBackCount(st.record);
      if (st.machine === 'opponentTurn' || st.machine === 'checkingMove') n = Math.min(1, st.record.plies.length);
      if (n <= 0) return;
      serial++;
      clearNudgeTimer();
      const record = dropPlies(st.record, n);
      if (activeLesson) activeLesson = { id: activeLesson.id, plyIndex: record.plies.length };
      set({ ...resetBoardEffects(), record, lastOpponentMove: record.plies.filter((p) => p.by === 'opponent').at(-1)?.uci });
      useCoach.getState().close();
      saveGame();
      resumeTurn();
    },

    newGame() {
      const st = get();
      serial++;
      clearNudgeTimer();
      if (practiceTimer) clearTimeout(practiceTimer);
      playSound('reset');
      // ladder: 3 wins or 3 losses in a row offers the next or previous opponent (8.2)
      const ladder = profileOf(st.saved, st.mode).ladder;
      let offer: Level | null = null;
      const climbing = st.mode === 'kid' && st.nextOpponent === 'computer';
      if (climbing && ladder.winsInRow >= 3 && st.level < 5) offer = toLevel(st.level + 1) as Level;
      if (climbing && ladder.lossesInRow >= 3 && st.level > 1) offer = toLevel(st.level - 1) as Level;
      const saved = structuredClone(st.saved);
      delete profileOf(saved, st.mode).game;
      if (offer) profileOf(saved, st.mode).ladder = { winsInRow: 0, lossesInRow: 0 };
      persist(saved);
      activeLesson = null;
      announcedOpenings = new Set<string>();
      set({ ...resetBoardEffects(), record: null, machine: 'setup', practice: null, lastOpponentMove: undefined, ladderOffer: offer, thinking: false });
      useCoach.getState().close();
      greet();
      if (offer) say(offer > st.level ? 'ladder.up' : 'ladder.down', { opp: oppName(offer) }, { persist: true });
    },

    nudgeRetry() {
      undoNudgedMove();
    },

    nudgeAnyway() {
      const st = get();
      if (st.machine !== 'nudgeOpen' || !st.record) return;
      clearNudgeTimer();
      set({ nudge: null, wobble: null, nudgeLimits: nudgeLimitsAfter(st.nudgeLimits, 'anyway') });
      useCoach.getState().close();
      const ply = st.record.plies[st.record.plies.length - 1];
      const ev = pendingSecretEvent;
      pendingSecretEvent = null;
      set({ machine: 'checkingMove' });
      if (ev) showSecret(ev);
      saveGame();
      const end = afterMove(st.record);
      if (end) finish(end);
      else if (ply) void opponentTurn();
    },

    nudgeShow() {
      const st = get();
      if (st.machine !== 'nudgeOpen' || !st.nudge || st.nudge.phase === 'showing') return;
      const n = st.nudge.n;
      set({ nudge: { n, phase: 'showing' } });
      say(n.showLineId, n.slots as Record<string, string | undefined>, { marks: n.showMarks, persist: true });
    },

    badgeTap() {
      const st = get();
      const b = st.badge;
      if (!b || !b.secret) return;
      const script = b.uci ? demoScript(b.secret, b.fen, b.uci) : null;
      if (!script) return;
      set({ demo: script, beforeDemo: st.machine === 'demo' ? st.beforeDemo : st.machine, machine: 'demo', badge: { ...b, tuck: true } });
      if (script.lineId) say(script.lineId, script.slots);
    },

    badgeTucked() {
      set({ badge: null });
    },

    faceDownTap() {
      const st = get();
      const s = st.faceDown;
      set({ faceDown: null });
      if (s === 'fork' || s === 'pin' || s === 'discoveredCheck') useCoach.getState().tacticHint(s === 'discoveredCheck' ? 'discoveredCheck' : s);
    },

    endDemo() {
      const st = get();
      if (st.machine !== 'demo') {
        set({ demo: null });
        return;
      }
      set({ demo: null, machine: st.beforeDemo ?? 'playerTurn', beforeDemo: null });
    },

    openTray(open) {
      set({ trayOpen: open, pickerOpen: false });
    },

    replaySecret(kind) {
      const st = get();
      const rec = st.secrets.records[kind];
      if (!rec) return;
      const script = demoScript(kind, rec.fen, rec.move);
      set({ trayOpen: false });
      if (!script) return;
      set({ demo: script, beforeDemo: st.machine === 'demo' ? st.beforeDemo : st.machine, machine: 'demo' });
      if (script.lineId) say(script.lineId, script.slots);
    },

    replayBestMove() {
      const st = get();
      const best = st.bestMove;
      if (!best) return;
      const parsed = parseUci(best.uci);
      const before = tryLoad(best.fenBefore);
      const piece = parsed && before ? before.get(parsed.from) : null;
      if (!parsed || !piece) return;
      const code = `${piece.color}${piece.type}`;
      const script: DemoScript = {
        fen: best.fenBefore,
        uci: best.uci,
        durationMs: 3600,
        lineId: 'game.bestMove',
        slots: { chip: best.chip, line: best.line },
        steps: [
          {
            atMs: 0,
            dim: true,
            marks: [{ type: 'focus', square: parsed.from }, ...best.marks],
          },
          {
            atMs: 700,
            dim: true,
            hide: [parsed.from],
            marks: [{ type: 'ghost', piece: code, from: parsed.from, square: parsed.to }, ...best.marks],
          },
        ],
      };
      set({ demo: script, beforeDemo: st.machine === 'demo' ? st.beforeDemo : st.machine, machine: 'demo' });
      useCoach.getState().say(`Your best move: ${best.chip}! ${best.line}`, {
        concept: { chip: best.chip, term: best.term },
        persist: true,
      });
    },

    togglePicker() {
      set((s) => ({ pickerOpen: !s.pickerOpen, trayOpen: false }));
    },

    pickLevel(level) {
      const st = get();
      const saved = structuredClone(st.saved);
      profileOf(saved, st.mode).level = level;
      persist(saved);
      set({ level, pickerOpen: false, ladderOffer: null });
      useCoach.getState().close();
      if (st.machine === 'setup') greet();
    },

    setCorner(open) {
      set({ cornerOpen: open, trayOpen: false, pickerOpen: false });
    },

    setMode(mode) {
      const st = get();
      if (mode === st.mode) return;
      saveGame();
      serial++;
      clearNudgeTimer();
      const saved = structuredClone(get().saved);
      saved.mode = mode;
      persist(saved);
      const prof = profileOf(saved, mode);
      set({ ...resetBoardEffects(), mode, level: prof.level, settings: { ...defaultSettings(mode), ...prof.settings }, practice: null, record: null, machine: 'setup', lastOpponentMove: undefined, thinking: false });
      useCoach.getState().close();
      const rec = prof.game ? fromSaved(prof.game) : null;
      if (rec) {
        set({ record: rec, nextOpponent: rec.opponent, lastOpponentMove: rec.plies.filter((p) => p.by === 'opponent').at(-1)?.uci });
        resumeTurn();
      } else greet();
    },

    setSetting(key, value) {
      const st = get();
      const saved = structuredClone(st.saved);
      const prof = profileOf(saved, st.mode);
      prof.settings = { ...st.settings, [key]: value };
      persist(saved);
      set({ settings: prof.settings });
      if (key === 'volume') setVolume(Number(value));
      if (key === 'speak' && !value) coachSpeaker().stop();
      if (key === 'ollie' || key === 'ollieWithFriend') ollieSwitched();
      if (key === 'whisperBar' && value && st.record) void updateWhisper(currentFen(st.record));
    },

    setPlayerName(name) {
      persist({ ...get().saved, playerName: name.slice(0, 24) });
    },

    updateSaved(patch) {
      persist(patch(structuredClone(get().saved)));
    },

    togglePractice() {
      if (get().practice) closePractice();
      else startPractice();
    },

    practiceMore() {
      startPractice();
    },

    practiceSafe(safe) {
      const p = get().practice;
      if (!p || p.phase !== 'waiting') return;
      const pos = p.positions[p.index];
      if (checkAnswer(pos, { kind: 'safe', safe })) practiceRight();
      else practiceNotYet(null);
    },

    viewMove(ply) {
      set({ viewPly: ply });
    },

    loadFen(fen, playerColour) {
      if (!isPlayableFen(fen)) return false;
      if (get().practice) {
        if (practiceTimer) clearTimeout(practiceTimer);
        set({ practice: null });
      }
      startGame(fen, playerColour ?? turnOf(fen), 'computer');
      return true;
    },

    setLevel(level) {
      get().pickLevel(toLevel(level) as Level);
    },

    setSeed(seed) {
      rng = mulberry32(seed >>> 0);
      set({ seed });
    },

    scriptOpponent(moves) {
      set({ scripted: [...moves] });
    },

    restore() {
      const st = get();
      const prof = profileOf(st.saved, st.mode);
      const rec = prof.game ? fromSaved(prof.game) : null;
      if (!rec) {
        greet();
        return;
      }
      if (prof.game?.gift) giftState = { movesSinceGift: prof.game.gift.movesSinceGift };
      hintsUsedThisGame = prof.game?.hintsUsed ?? 0;
      playerMovesThisGame = prof.game?.playerMoves ?? rec.plies.filter((p) => p.by === 'player').length;
      announcedOpenings = new Set<string>();
      activeLesson = null;
      set({ record: rec, nextOpponent: rec.opponent, lastOpponentMove: rec.plies.filter((p) => p.by === 'opponent').at(-1)?.uci });
      resumeTurn();
    },
  };

  function playerMove(uci: string): void {
    const st = get();
    if (!st.record) return;
    const played = playOn(st.record, uci);
    if (!played) return;
    if (st.machine === 'friendTurn') {
      useCoach.getState().close();
      set({ selected: null });
      commitOpponentMove(played.record, played.ply);
      return;
    }
    usedHintForMove = useCoach.getState().marks.some((m) => m.type === 'arrow-idea');
    useCoach.getState().close();
    set({ record: played.record, selected: null, faceDown: null });
    void checkMove(played.ply);
  }
});

// ---------------------------------------------------------------- selectors for the board

export function boardFen(st: GameState): string {
  if (st.practice) return st.practice.fen || START_FEN;
  if (st.record && st.viewPly !== null) {
    const ply = st.record.plies[st.viewPly];
    if (ply) return ply.fenAfter;
  }
  return fenOf(st);
}

export function boardTargets(st: GameState, from: Square): { to: Square; capture: boolean }[] {
  const fen = boardFen(st);
  if (st.practice) {
    if (st.practice.phase !== 'waiting') return [];
    const t = st.practice.positions[st.practice.index]?.type;
    if (t === 'spot' || t === 'safe-or-not') return [];
  } else if (!isPersonsTurn(st.machine) || st.viewPly !== null) return [];
  return targetsOf(fen).get(from) ?? [];
}

export function lastMoveOf(st: GameState): { from: Square; to: Square } | null {
  if (st.practice || !st.record) return null;
  const plies = st.record.plies;
  const i = st.viewPly ?? plies.length - 1;
  const p = plies[i];
  return p ? { from: p.from, to: p.to } : null;
}

export function capturedOf(st: GameState): { byPlayer: PieceCode[]; byOpponent: PieceCode[] } {
  if (!st.record || st.practice) return { byPlayer: [], byOpponent: [] };
  return capturedPiles(st.record);
}

export function orientationOf(st: GameState): Color {
  if (st.practice) return turnOf(boardFen(st));
  const c = st.settings.flipEachTurn ? handOf(st) : (st.record?.playerColour ?? 'w');
  return st.settings.flipBoard ? opposite(c) : c;
}

export function statusWord(st: GameState): string {
  if (!st.engineReady && st.machine !== 'setup') return 'setting up';
  switch (st.machine) {
    case 'opponentTurn':
      return 'thinking';
    case 'nudgeOpen':
    case 'checkingMove':
      return 'waiting for you';
    case 'setup':
      return st.engineReady ? 'your move' : 'setting up';
    default:
      return 'your move';
  }
}
