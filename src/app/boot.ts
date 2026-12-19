// Startup: Ollie's host, the first-touch unlock (traps 1 and 3), the engines after first paint, the saved
// game, and the test hooks with ?test=1.
import { unlockAudio } from '../audio/context';
import { setAudioLog, setSoundSeed, setVolume } from '../audio/sound';
import { initCoach, unlockSpeech, useCoach } from '../coach/coachStore';
import type { LlmSettings } from '../coach/llm/types';
import type { SpeakerMode } from '../coach/voice/speak';
import { enginesReady, startEngines, enginesIfStarted } from '../engine/appEngines';
import { setOpeningTable } from '../chess/openings';
import type { OpeningTable } from '../chess/openings';
import { boardFen, flushSaved, ollieOn, useGame } from '../game/gameStore';
import { currentFen } from '../game/history';
import { installTestHooks } from '../test/hooks';
import { initMic, loadVoices } from './voice';


export function boot(): void {
  const params = new URLSearchParams(location.search);
  const test = params.get('test') === '1';
  const voiceParam = params.get('voice');
  const voice: SpeakerMode = test && (voiceParam === 'mock' || voiceParam === 'none') ? voiceParam : 'real';
  const g = useGame.getState();
  const speaker = initCoach({
    voice,
    voiceURI: g.saved.voice.voiceURI,
    rate: g.saved.voice.rate,
    remoteTts: voice === 'real' && !test,
    host: {
      snapshot() {
        const st = useGame.getState();
        const rec = st.record;
        const plies = rec?.plies ?? [];
        const lastOpp = [...plies].reverse().find((p) => p.by === 'opponent');
        const lastMine = [...plies].reverse().find((p) => p.by === 'player');
        return {
          fen: boardFen(st),
          player: rec?.playerColour ?? 'w',
          mode: st.mode,
          level: st.level,
          oppName: rec?.playerColour === 'b' ? 'White' : 'Black',
          playerName: st.saved.playerName,
          selected: st.selected,
          lastMovedSquare: lastMine?.to ?? null,
          lastOpponentMove: lastOpp ? { fenBefore: lastOpp.fenBefore, uci: lastOpp.uci, gift: !!lastOpp.gift } : undefined,
          speak: st.settings.speak,
          inGame: !!rec && !st.practice && st.machine !== 'setup',
          present: ollieOn(st),
          llm: test ? { provider: 'none' } : (st.saved.llm as LlmSettings),
        };
      },
      analyst: () => enginesIfStarted()?.analystApi ?? null,
      takeBack: () => useGame.getState().takeBack(),
      newGame: () => {
        if (useGame.getState().machine === 'gameOver') useGame.getState().newGame();
      },
      greet: () => {
        const st = useGame.getState();
        if (st.machine === 'setup') st.restore();
      },
      startDemo: (script) =>
        useGame.setState((st) => ({
          demo: script,
          beforeDemo: st.machine === 'demo' ? st.beforeDemo : st.machine,
          machine: 'demo',
        })),
    },
  });
  const nameParam = params.get('name')?.trim();
  if (nameParam) g.setPlayerName(nameParam);

  setVolume(g.settings.volume);
  initMic();

  if (test) {
    const seed = Number(params.get('seed') ?? '7') >>> 0;
    g.setSeed(seed);
    setSoundSeed(seed);
    const hooks = installTestHooks(speaker);
    setAudioLog(hooks.audioLog);
    const mode = params.get('mode');
    if (mode === 'grownup' || mode === 'kid') g.setMode(mode);
    const level = params.get('level');
    if (level) useGame.getState().setLevel(Number(level));
  } else {
    g.setSeed((Date.now() ^ (performance.now() * 1000)) >>> 0);
  }

  // the first touch of the session starts sound and speech; later touches resume a suspended context
  window.addEventListener(
    'pointerdown',
    () => {
      unlockAudio();
      unlockSpeech();
    },
    { capture: true },
  );
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSaved();
  });
  window.addEventListener('pagehide', flushSaved);

  const fen = test ? params.get('fen') : null;
  if (fen) useGame.getState().loadFen(fen);
  else useGame.getState().restore();

  // engines and opening book after the first paint
  requestAnimationFrame(() =>
    setTimeout(() => {
      startEngines();
      void enginesReady.then(() => useGame.setState({ engineReady: true }));
      loadVoices();
      void import('../data/openings.json')
        .then((m) => setOpeningTable((m.default ?? m) as unknown as OpeningTable))
        .catch(() => undefined);
    }, 0),
  );
  void useCoach;
  void currentFen;
}
