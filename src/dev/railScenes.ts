// A dev harness for everything beside the board (?harness=rail&scene=...). It holds the rail's view
// state and plays a small make-believe of the coach, so every control can be pressed and every state
// seen before the real stores exist. Board positions go through the board harness (harnessStore).
import { create } from 'zustand';
import type { CSSProperties } from 'react';
import type { Color, PieceSymbol, SecretKind, Square } from '../chess/types';
import { START_FEN, tryLoad } from '../chess/rules';
import type { Mark, Mode } from '../coach/types';
import { defaultSettings } from '../game/persistence';
import type { CornerLlm, CornerSettings, CornerVoice, LlmTest, MicState, VoiceOption } from '../grownup/Corner';
import type { AskState } from '../rail/AskButton';
import { OPPONENTS, tilesFor } from '../rail/railLogic';
import type { CapturedCode, Level, MoveEntry, TileId } from '../rail/railLogic';
import { CASTLING_DEMO, EN_PASSANT, EN_PASSANT_DEMO, ITALIAN } from './samples';
import { logSound, useHarness } from './harnessStore';
import type { SceneName } from './railSceneNames';

export { SCENES } from './railSceneNames';
export type { SceneName } from './railSceneNames';

export type PromptKind = 'nudge' | 'practice-end' | 'play-again' | null;

export interface RailHarnessState {
  scene: SceneName;
  mode: Mode;
  level: Level;
  status: string;
  line: string | null;
  lineKey: number;
  activeSentence: number | null;
  sentenceKey: number;
  nodKey: number;
  followUp: string | null;
  sidePick: boolean;
  listening: boolean;
  askState: AskState;
  micReady: boolean;
  tacticDot: boolean;
  tilesOpen: boolean;
  opponentMoved: boolean;
  safePiece: PieceSymbol | null;
  prompt: PromptKind;
  celebrate: boolean;
  practice: number | null;
  badge: { key: number; title: string; tuck: boolean } | null;
  faceDown: boolean;
  pickerOpen: boolean;
  ladder: { offered: Level } | null;
  trayOpen: boolean;
  found: SecretKind[];
  cornerOpen: boolean;
  mic: MicState;
  settings: Record<Mode, CornerSettings>;
  playerName: string;
  voice: CornerVoice;
  llm: CornerLlm;
  llmTest: LlmTest;
  callsThisHour: number;
  whisper: { share: number; score: string };
  opening: { name: string; eco: string; idea: string | null } | null;
  moves: MoveEntry[];
  viewing: number | null;
  /** the position the move list replays from */
  movesFrom: string;
  newGameNeedsConfirm: boolean;
  secretsGlintKey: number;

  setScene(scene: SceneName): void;
  askTap(): void;
  askHoldStart(): void;
  askHoldEnd(): void;
  askStop(): void;
  tile(id: TileId): void;
  askText(text: string): void;
  owlTap(): void;
  followUpPress(): void;
  nudgeRetry(): void;
  nudgeAnyway(): void;
  takeBack(): void;
  togglePractice(): void;
  openTray(): void;
  closeTray(): void;
  replay(kind: SecretKind): void;
  newGame(): void;
  tokenTap(): void;
  pickLevel(level: Level): void;
  pickSide(side: Color): void;
  playAgain(): void;
  fiveMore(): void;
  badgeTap(): void;
  badgeTucked(): void;
  faceDownTap(): void;
  knob(open: boolean): void;
  setMode(mode: Mode): void;
  setSetting<K extends keyof CornerSettings>(key: K, value: CornerSettings[K]): void;
  setVoice(patch: Partial<CornerVoice>): void;
  setLlm(patch: Partial<CornerLlm>): void;
  testLlm(): void;
  viewPly(ply: number): void;
}

const GROWNUP_LINE = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3'];
const GROWNUP_FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQK2R b KQkq - 0 5';
const FRIED_LIVER = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5', 'Nxf7', 'Kxf7', 'Qf3+', 'Ke6', 'Nc3'];
const FRIED_LIVER_FEN = 'r1bq1b1r/ppp3pp/2n1k3/3np3/2B5/2N2Q2/PPPP1PPP/R1B1K2R b KQ - 3 8';
const SAFETY_FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R b KQkq - 0 5';
const CASTLED_FEN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4';
const NUDGE_FEN = 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 3 3';
const TAKE_FEN = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4';
const PRACTICE_FEN = '5bk1/6p1/1p3n1n/R6p/8/2P4B/1P1P1PP1/7K w - - 0 1';
const MATE_FEN = 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 1 1';
const FORK_FEN = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';

const ITALIAN_IDEA = 'White aims the bishop at f7 and prepares c3 and d4. Black develops and keeps an eye on the centre.';

/** the canned answers of the make-believe coach */
const ANSWERS: Record<TileId, { line: string; marks: Mark[] }> = {
  safe: {
    line: 'The bishop looks at your pawn. Your king protects it, so it is safe.',
    marks: [
      { type: 'arrow-attack', from: 'c5', to: 'f2' },
      { type: 'guard', from: 'e1', to: 'f2' },
    ],
  },
  hint: { line: 'Castle. Your king hides behind the pawns.', marks: [{ type: 'arrow-idea', from: 'e1', to: 'g1' }] },
  why: { line: 'Black developed the bishop into the game. Keep developing your pieces too!', marks: [{ type: 'arrow-idea', from: 'f8', to: 'c5' }] },
  take: { line: 'Nothing is free right now. Every piece is protected.', marks: [] },
  best: { line: 'Best is d4 (+0.4). Line: d4 exd4 cxd4.', marks: [{ type: 'arrow-idea', from: 'd3', to: 'd4' }] },
  threat: { line: 'No direct threat. Black is getting ready to castle.', marks: [] },
  position: {
    line: 'Quiet and solid. You hold e4 and get ready for d4 later. Castling next keeps the king safe while you build.',
    marks: [],
  },
};

const PIECE_COUNT: Record<PieceSymbol, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };

/** what each side has lost, from the position alone (good enough for the harness) */
export function capturedFromFen(fen: string, player: Color): { byPlayer: CapturedCode[]; byOpponent: CapturedCode[] } {
  const field = fen.split(' ')[0];
  const left: Record<string, number> = {};
  for (const ch of field) if (/[a-zA-Z]/.test(ch)) left[ch] = (left[ch] ?? 0) + 1;
  const missing = (color: Color): CapturedCode[] => {
    const out: CapturedCode[] = [];
    for (const p of ['p', 'n', 'b', 'r', 'q'] as PieceSymbol[]) {
      const have = left[color === 'w' ? p.toUpperCase() : p] ?? 0;
      for (let i = have; i < PIECE_COUNT[p]; i++) out.push(`${color}${p}`);
    }
    return out;
  };
  const opp: Color = player === 'w' ? 'b' : 'w';
  return { byPlayer: missing(opp), byOpponent: missing(player) };
}

const DEMOS: Partial<Record<SecretKind, { fen: string; demo: typeof CASTLING_DEMO }>> = {
  castling: { fen: ITALIAN, demo: CASTLING_DEMO },
  enPassant: { fen: EN_PASSANT, demo: EN_PASSANT_DEMO },
};

// timers of the make-believe coach, cleared on every new scene
let timers: ReturnType<typeof setTimeout>[] = [];
function later(ms: number, fn: () => void): void {
  timers.push(setTimeout(fn, ms));
}
function clearTimers(): void {
  for (const t of timers) clearTimeout(t);
  timers = [];
}

let serial = 1;

function board(fen: string, marks: Mark[] = [], lastMove?: { from: Square; to: Square }, orientation: Color = 'w'): void {
  const h = useHarness.getState();
  h.loadFen(fen, marks);
  useHarness.setState({ lastMove: lastMove ?? null, orientation });
}

const REST: Omit<RailHarnessState, keyof Actions | 'settings' | 'playerName' | 'voice' | 'llm' | 'callsThisHour' | 'found' | 'mic'> = {
  scene: 'rest',
  mode: 'kid',
  level: 1,
  status: 'your move',
  line: null,
  lineKey: 0,
  activeSentence: null,
  sentenceKey: 0,
  nodKey: 0,
  followUp: null,
  sidePick: false,
  listening: false,
  askState: 'idle',
  micReady: false,
  tacticDot: false,
  tilesOpen: false,
  opponentMoved: false,
  safePiece: null,
  prompt: null,
  celebrate: false,
  practice: null,
  badge: null,
  faceDown: false,
  pickerOpen: false,
  ladder: null,
  trayOpen: false,
  cornerOpen: false,
  llmTest: { state: 'idle' },
  whisper: { share: 0.56, score: '+0.3' },
  opening: null,
  moves: [],
  viewing: null,
  movesFrom: START_FEN,
  newGameNeedsConfirm: true,
  secretsGlintKey: 0,
};

type Actions = Pick<
  RailHarnessState,
  | 'setScene'
  | 'askTap'
  | 'askHoldStart'
  | 'askHoldEnd'
  | 'askStop'
  | 'tile'
  | 'askText'
  | 'owlTap'
  | 'followUpPress'
  | 'nudgeRetry'
  | 'nudgeAnyway'
  | 'takeBack'
  | 'togglePractice'
  | 'openTray'
  | 'closeTray'
  | 'replay'
  | 'newGame'
  | 'tokenTap'
  | 'pickLevel'
  | 'pickSide'
  | 'playAgain'
  | 'fiveMore'
  | 'badgeTap'
  | 'badgeTucked'
  | 'faceDownTap'
  | 'knob'
  | 'setMode'
  | 'setSetting'
  | 'setVoice'
  | 'setLlm'
  | 'testLlm'
  | 'viewPly'
>;

export const useRail = create<RailHarnessState>()((set, get) => {
  /** Ollie speaks a line: one dip per sentence and a read-along, then he rests. */
  const speak = (line: string, marks: Mark[] = []) => {
    clearTimers();
    const sentences = line.split(/(?<=[.!?])\s+/).filter(Boolean);
    useHarness.getState().setMarks(marks);
    set((s) => ({ askState: 'speaking', line, lineKey: s.lineKey + 1, activeSentence: 0, sentenceKey: s.sentenceKey + 1, tilesOpen: false, listening: false }));
    sentences.forEach((_, i) => {
      if (i === 0) return;
      later(i * 1900, () => set((s) => ({ activeSentence: i, sentenceKey: s.sentenceKey + 1 })));
    });
    later(sentences.length * 1900, () => set({ askState: 'idle', activeSentence: null }));
  };

  const scene = (name: SceneName) => {
    clearTimers();
    const keep = { settings: get().settings, playerName: get().playerName, voice: get().voice, llm: get().llm, found: get().found };
    set({ ...REST, ...keep, scene: name, lineKey: get().lineKey + 1, secretsGlintKey: get().secretsGlintKey });
    switch (name) {
      case 'rest':
        board(START_FEN);
        break;
      case 'tiles':
      case 'tiles-mic':
        board(ITALIAN, [], { from: 'f8', to: 'c5' });
        set({ tilesOpen: true, opponentMoved: true, micReady: name === 'tiles-mic', line: name === 'tiles-mic' ? 'Tap a question. Or hold my button and talk.' : 'Tap a question.' });
        break;
      case 'speaking':
        board(SAFETY_FEN, [], { from: 'd2', to: 'd3' });
        set({ status: 'thinking', opponentMoved: true });
        speak(ANSWERS.safe.line, ANSWERS.safe.marks);
        break;
      case 'follow-up':
        board(TAKE_FEN, [], { from: 'f6', to: 'e4' });
        set({ opponentMoved: true, line: 'Black left a piece open. Can you find it?', followUp: 'Show me' });
        break;
      case 'badge':
        board(CASTLED_FEN, [], { from: 'e1', to: 'g1' });
        useHarness.getState().sparkleAt(['g1', 'f1']);
        set({ status: 'thinking', opponentMoved: true, badge: { key: serial++, title: 'Castling', tuck: false }, line: 'You found a secret move.' });
        break;
      case 'nudge':
      case 'nudge-show':
        board(NUDGE_FEN, name === 'nudge-show' ? [{ type: 'arrow-attack', from: 'd8', to: 'g5' }, { type: 'danger', square: 'g5' }] : [], { from: 'f3', to: 'g5' });
        if (name === 'nudge') useHarness.getState().wobbleAt('g5');
        set({
          status: 'waiting for you',
          opponentMoved: true,
          prompt: 'nudge',
          line: name === 'nudge' ? 'Hmm, look closely. Can anything take your knight there?' : 'See? The queen can take it.',
        });
        break;
      case 'tray':
        board(START_FEN);
        set({ trayOpen: true, found: ['castling', 'enPassant', 'fork'] });
        break;
      case 'corner':
        board(START_FEN);
        set({ cornerOpen: true });
        break;
      case 'practice':
        board(PRACTICE_FEN);
        set({ practice: 2, status: '', line: 'One of your pieces is in danger. Tap it.' });
        break;
      case 'practice-end':
        board(PRACTICE_FEN, [{ type: 'safe', square: 'a4' }]);
        set({ practice: 5, status: '', line: 'All five. Back to your game?', prompt: 'practice-end', nodKey: get().nodKey + 1 });
        break;
      case 'picker':
        board(START_FEN);
        set({ pickerOpen: true });
        break;
      case 'ladder':
        board(START_FEN);
        set({ ladder: { offered: 2 }, line: 'Level 2 would like to play you.' });
        break;
      case 'face-down':
        board(FORK_FEN);
        set({ faceDown: true, opponentMoved: true });
        break;
      case 'listening':
        board(SAFETY_FEN, [], { from: 'd2', to: 'd3' });
        set({ askState: 'listening', listening: true, micReady: true, opponentMoved: true });
        break;
      case 'thinking':
        board(SAFETY_FEN, [], { from: 'd2', to: 'd3' });
        set({ askState: 'thinking', micReady: true, line: 'Is my pawn safe?', opponentMoved: true });
        break;
      case 'side-pick':
        board(START_FEN);
        set({ sidePick: true, status: 'waiting for you', line: `Hello, ${get().playerName || 'Kid'}. Which pieces do you want?` });
        break;
      case 'game-over':
        board(MATE_FEN, [], { from: 'a1', to: 'a8' });
        later(380, () => useHarness.getState().tip('g8'));
        set({
          status: 'waiting for you',
          opponentMoved: true,
          prompt: 'play-again',
          celebrate: true,
          line: `Checkmate. You won, ${get().playerName || 'Kid'}.`,
          nodKey: get().nodKey + 1,
          newGameNeedsConfirm: false,
        });
        break;
      case 'grownup':
        board(GROWNUP_FEN, [], { from: 'd2', to: 'd3' });
        set({
          mode: 'grownup',
          level: 5,
          status: 'thinking',
          opponentMoved: true,
          opening: { name: 'Italian Game: Giuoco Pianissimo', eco: 'C54', idea: ITALIAN_IDEA },
          moves: GROWNUP_LINE.map((san) => ({ san })),
          line: 'Quiet and solid. You hold e4 and get ready for d4 later.',
          whisper: { share: 0.56, score: '+0.3' },
          settings: { ...get().settings, grownup: { ...get().settings.grownup, whisperBar: true } },
        });
        break;
      case 'grownup-tiles':
        board(FRIED_LIVER_FEN, [], { from: 'b1', to: 'c3' });
        set({
          mode: 'grownup',
          level: 3,
          status: 'thinking',
          opponentMoved: true,
          tilesOpen: true,
          line: 'Tap a question, or type one.',
          opening: { name: 'Italian Game: Two Knights Defense, Fried Liver Attack', eco: 'C57', idea: ITALIAN_IDEA },
          moves: FRIED_LIVER.map((san, i) => ({ san, tags: i === 10 ? ['fork'] : undefined })),
          whisper: { share: 0.71, score: '+1.6' },
          settings: { ...get().settings, grownup: { ...get().settings.grownup, whisperBar: true } },
        });
        break;
    }
  };

  const actions: Actions = {
    setScene: scene,

    askTap() {
      clearTimers();
      const s = get();
      if (s.tilesOpen) {
        set({ tilesOpen: false, line: null });
        return;
      }
      useHarness.getState().setMarks([]);
      set({
        tilesOpen: true,
        pickerOpen: false,
        askState: 'idle',
        line: s.mode === 'grownup' ? 'Tap a question, or type one.' : s.micReady ? 'Tap a question. Or hold my button and talk.' : 'Tap a question.',
        lineKey: s.lineKey + 1,
        followUp: null,
      });
    },
    askHoldStart() {
      clearTimers();
      logSound('listen-on');
      set({ askState: 'listening', listening: true, tilesOpen: false, line: null });
    },
    askHoldEnd() {
      logSound('listen-off');
      set((s) => ({ askState: 'thinking', listening: false, line: 'Is my pawn safe?', lineKey: s.lineKey + 1 }));
      later(1000, () => speak(ANSWERS.safe.line, ANSWERS.safe.marks));
    },
    askStop() {
      clearTimers();
      useHarness.getState().setMarks([]);
      set({ askState: 'idle', line: null, activeSentence: null });
    },
    tile(id) {
      clearTimers();
      const question = tilesFor(get().mode, { opponentShortName: OPPONENTS[get().level].shortName, opponentHasMoved: true }).find((t) => t.id === id);
      set((s) => ({ tilesOpen: false, askState: 'thinking', line: question?.label ?? null, lineKey: s.lineKey + 1 }));
      later(800, () => speak(ANSWERS[id].line, ANSWERS[id].marks));
    },
    askText(text) {
      set((s) => ({ tilesOpen: false, askState: 'thinking', line: text, lineKey: s.lineKey + 1 }));
      later(900, () => speak('I can answer questions about this game.'));
    },
    owlTap() {
      if (get().prompt !== 'nudge') return;
      useHarness.getState().setMarks([
        { type: 'arrow-attack', from: 'd8', to: 'g5' },
        { type: 'danger', square: 'g5' },
      ]);
      set((s) => ({ line: 'See? The queen can take it.', lineKey: s.lineKey + 1 }));
    },
    followUpPress() {
      useHarness.getState().setMarks([
        { type: 'target', square: 'e4' },
        { type: 'arrow-idea', from: 'c3', to: 'e4' },
      ]);
      set((s) => ({ followUp: null, line: 'Your knight can take the knight for free.', lineKey: s.lineKey + 1 }));
    },
    nudgeRetry() {
      board('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', [], { from: 'b8', to: 'c6' });
      set({ prompt: null, line: null, status: 'your move' });
    },
    nudgeAnyway() {
      useHarness.getState().setMarks([]);
      set({ prompt: null, line: null, status: 'thinking' });
    },
    takeBack() {
      useHarness.getState().takeBack();
    },
    togglePractice() {
      if (get().practice !== null) scene('rest');
      else scene('practice');
    },
    openTray() {
      set({ trayOpen: true, tilesOpen: false });
    },
    closeTray() {
      set({ trayOpen: false });
    },
    replay(kind) {
      const d = DEMOS[kind];
      if (!d) {
        useHarness.getState().sparkleAt(['e4', 'd5']);
        return;
      }
      board(d.fen);
      later(400, () => useHarness.getState().startDemo(d.demo));
    },
    newGame() {
      useHarness.getState().newGame();
      later(700, () => scene('side-pick'));
    },
    tokenTap() {
      set((s) => ({ pickerOpen: !s.pickerOpen, tilesOpen: false }));
    },
    pickLevel(level) {
      set({ level, pickerOpen: false, ladder: null });
      if (get().scene === 'ladder') scene('side-pick');
    },
    pickSide(side) {
      useHarness.setState({ orientation: side });
      set({ sidePick: false, line: null, status: side === 'w' ? 'your move' : 'thinking' });
    },
    playAgain() {
      useHarness.getState().newGame();
      later(600, () => scene('side-pick'));
    },
    fiveMore() {
      scene('practice');
    },
    badgeTap() {
      board(ITALIAN);
      later(400, () => useHarness.getState().startDemo(CASTLING_DEMO));
    },
    badgeTucked() {
      set({ badge: null });
    },
    faceDownTap() {
      set((s) => ({ faceDown: false, line: 'One of your pieces can attack two things at once.', lineKey: s.lineKey + 1 }));
    },
    knob(open) {
      set({ cornerOpen: open });
    },
    setMode(mode) {
      scene(mode === 'grownup' ? 'grownup' : 'rest');
      set({ cornerOpen: true });
    },
    setSetting(key, value) {
      const mode = get().mode;
      set((s) => ({ settings: { ...s.settings, [mode]: { ...s.settings[mode], [key]: value } } }));
      if (key === 'flipBoard') useHarness.setState({ orientation: value ? 'b' : 'w' });
    },
    setVoice(patch) {
      set((s) => ({ voice: { ...s.voice, ...patch } }));
      if (patch.listen) set({ mic: 'ready', micReady: true });
      if (patch.listen === false) set({ mic: 'off', micReady: false });
    },
    setLlm(patch) {
      set((s) => ({ llm: { ...s.llm, ...patch }, llmTest: { state: 'idle' } }));
    },
    testLlm() {
      set({ llmTest: { state: 'testing' } });
      later(900, () => set((s) => ({ llmTest: { state: 'ok', message: 'It works. The reply came back in 0.9 s.' }, callsThisHour: s.callsThisHour + 1 })));
    },
    viewPly(ply) {
      const s = get();
      const chess = tryLoad(s.movesFrom);
      if (!chess) return;
      for (const m of s.moves.slice(0, ply + 1)) chess.move(m.san);
      useHarness.getState().loadFen(chess.fen());
      set({ viewing: ply });
    },
  };

  return {
    ...REST,
    settings: { kid: defaultSettings('kid'), grownup: defaultSettings('grownup') },
    playerName: '',
    voice: { listen: false, rate: 1 },
    llm: { provider: 'none' },
    callsThisHour: 0,
    found: ['castling', 'enPassant', 'fork'],
    mic: 'off',
    ...actions,
  };
});

/** English voices for the corner: the browser's own, or a few names when it has none (headless). */
export function harnessVoices(): VoiceOption[] {
  const real = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')) : [];
  if (real.length) return real.map((v) => ({ voiceURI: v.voiceURI, name: v.name, lang: v.lang }));
  return [
    { voiceURI: 'samantha', name: 'Samantha', lang: 'en-US' },
    { voiceURI: 'serena', name: 'Serena (Premium)', lang: 'en-GB' },
    { voiceURI: 'karen', name: 'Karen', lang: 'en-AU' },
  ];
}

/** the small floating scene picker of the harness (dev only, hidden with ?panel=0) */
export const SCENE_PICKER_STYLE: CSSProperties = {
  position: 'fixed',
  left: 6,
  bottom: 4,
  zIndex: 60,
  font: '12px/1.2 var(--font-body)',
  opacity: 0.75,
};
