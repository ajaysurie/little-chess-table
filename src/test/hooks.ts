// window.__sct, only with ?test=1 (DESIGN.md 9.5).
import { audioState } from '../audio/context';
import { useCoach } from '../coach/coachStore';
import type { Speaker } from '../coach/voice/speak';
import { enginesReady } from '../engine/appEngines';
import { boardFen, useGame } from '../game/gameStore';
import type { ModeKey } from '../game/persistence';
import type { Color } from '../chess/types';

export interface TestHooks {
  ready: Promise<void>;
  state(): { fen: string; machine: string; mode: string; level: number; lastOpponentMove?: string; playerColour?: Color };
  loadFen(fen: string, opts?: { playerColour?: Color }): boolean;
  setSeed(n: number): void;
  setLevel(n: number): void;
  setMode(m: ModeKey): void;
  scriptOpponent(moves: string[]): void;
  hear(text: string): void;
  marks(): { type: string; from?: string; to?: string; square?: string }[];
  audioLog: string[];
  spoken: string[];
  audioState(): string;
  practice: { current(): { fen: string; type: string; inDanger: string[] } | null };
}

export function installTestHooks(speaker: Speaker): TestHooks {
  const hooks: TestHooks = {
    ready: enginesReady,
    state() {
      const g = useGame.getState();
      const out: ReturnType<TestHooks['state']> = { fen: boardFen(g), machine: g.machine, mode: g.mode, level: g.level };
      if (g.lastOpponentMove) out.lastOpponentMove = g.lastOpponentMove;
      if (g.record) out.playerColour = g.record.playerColour;
      return out;
    },
    loadFen: (fen, opts) => useGame.getState().loadFen(fen, opts?.playerColour),
    setSeed: (n) => useGame.getState().setSeed(n),
    setLevel: (n) => useGame.getState().setLevel(n),
    setMode: (m) => useGame.getState().setMode(m),
    scriptOpponent: (moves) => useGame.getState().scriptOpponent(moves),
    hear: (text) => useCoach.getState().hear([text]),
    marks: () =>
      useCoach.getState().marks.map((m) => {
        const o: { type: string; from?: string; to?: string; square?: string } = { type: m.type };
        if (m.from) o.from = m.from;
        if (m.to) o.to = m.to;
        if (m.square) o.square = m.square;
        return o;
      }),
    audioLog: [],
    get spoken() {
      return speaker.spoken;
    },
    audioState: () => audioState(),
    practice: {
      current() {
        const p = useGame.getState().practice;
        const pos = p?.positions[p.index];
        return pos ? { fen: pos.fen, type: pos.type, inDanger: [...pos.inDanger] } : null;
      },
    },
  };
  (window as unknown as { __sct: TestHooks }).__sct = hooks;
  return hooks;
}
