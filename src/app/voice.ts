// Ollie's ears and the Smarter Ollie settings: hold Ask Ollie to talk (DESIGN.md 7.3), the voice list and
// sample, and the language model's Test button (7.8).
import { create } from 'zustand';
import { playSound, setMicOpen } from '../audio/sound';
import { coachSpeaker, useCoach } from '../coach/coachStore';
import { renderLine } from '../coach/lines';
import { createListener, micSupport, testListen } from '../coach/voice/listen';
import type { Listener } from '../coach/voice/listen';
import { callsThisHour, defaultModel, testConnection } from '../coach/llm/client';
import type { LlmSettings } from '../coach/llm/types';
import { useGame } from '../game/gameStore';
import type { LlmTest } from '../grownup/Corner';

interface VoiceUi {
  voices: { voiceURI: string; name: string; lang: string }[];
  llmTest: LlmTest;
}

const useVoiceUi = create<VoiceUi>()(() => ({ voices: [], llmTest: { state: 'idle' } }));

let listener: Listener | null = null;
let listenStart: ReturnType<typeof setTimeout> | null = null;

/** Sets the microphone state from the saved setting and what the browser offers. */
export function initMic(): void {
  const listen = useGame.getState().saved.voice.listen;
  const supported = micSupport() === 'available';
  useCoach.setState({ mic: !supported ? 'unsupported' : listen ? 'ready' : 'off' });
}

export function loadVoices(): void {
  void coachSpeaker()
    .listVoices()
    .then((list) => useVoiceUi.setState({ voices: list.map((v) => ({ voiceURI: v.voiceURI, name: v.name, lang: v.lang })) }))
    .catch(() => undefined);
}

/** Tap-to-talk / tap-to-stop voice ask: starts recognition synchronously inside the tap gesture so iOS/iPadOS Safari honors it. */
function toggleListen(): void {
  const coach = useCoach.getState();
  if (coach.phase === 'listening') {
    holdEnd();
    return;
  }
  if (micSupport() !== 'available') {
    useCoach.setState({ mic: 'unsupported' });
    useCoach.getState().say('Voice is not available in this browser. Tap a button below.', { keepTiles: true });
    return;
  }
  coachSpeaker().stop();
  playSound('listen-on');
  setMicOpen(true);
  useCoach.setState({ phase: 'listening', mic: 'ready' });
  const g = useGame.getState();
  if (!g.saved.voice.listen) g.updateSaved((s) => ({ ...s, voice: { ...s.voice, listen: true } }));
  listener ??= createListener({ lang: g.saved.voice.lang });
  void listener.start().then((result) => {
    setMicOpen(false);
    playSound('listen-off');
    if (result.ok) {
      useCoach.getState().hear(result.alternatives);
      return;
    }
    if (result.error === 'blocked') {
      useGame.getState().updateSaved((s) => ({ ...s, voice: { ...s.voice, listen: false } }));
      useCoach.setState({ mic: 'blocked', phase: 'idle' });
      useCoach.getState().say('Allow the microphone in Safari settings to talk to me.', { keepTiles: true });
      return;
    }
    useCoach.setState({ phase: 'idle' });
    if (result.error === 'unheard') {
      const mode = useGame.getState().mode;
      useCoach.getState().say(renderLine('ask.unheard', mode), { keepTiles: true });
    }
  });
}

function holdStart(): void {
  if (useCoach.getState().mic !== 'ready') return;
  coachSpeaker().stop();
  playSound('listen-on');
  useCoach.setState({ phase: 'listening' });
  listenStart = setTimeout(() => {
    listenStart = null;
    setMicOpen(true);
    listener ??= createListener({ lang: useGame.getState().saved.voice.lang });
    void listener.start().then((result) => {
      setMicOpen(false);
      playSound('listen-off');
      if (result.ok) {
        useCoach.getState().hear(result.alternatives);
        return;
      }
      if (result.error === 'blocked') {
        useGame.getState().updateSaved((s) => ({ ...s, voice: { ...s.voice, listen: false } }));
        useCoach.setState({ mic: 'blocked', phase: 'idle' });
        return;
      }
      useCoach.setState({ phase: 'idle' });
      if (result.error === 'unheard') {
        const mode = useGame.getState().mode;
        useCoach.getState().askTap();
        useCoach.getState().say(renderLine('ask.unheard', mode), { keepTiles: true });
      } else useCoach.getState().askTap();
    });
  }, 180);
}

function holdEnd(): void {
  if (listenStart) {
    clearTimeout(listenStart);
    listenStart = null;
    useCoach.setState({ phase: 'idle' });
    return;
  }
  listener?.stop();
}

function onVoice(patch: { listen?: boolean; voiceURI?: string; rate?: number }): void {
  const g = useGame.getState();
  g.updateSaved((s) => ({ ...s, voice: { ...s.voice, ...patch } }));
  if (patch.voiceURI !== undefined) coachSpeaker().setVoice(patch.voiceURI);
  if (patch.rate !== undefined) coachSpeaker().setRate(patch.rate);
  if (patch.listen === true) {
    // the one-second test listen makes the browser ask the grown-up for the microphone (7.3)
    void testListen({ lang: g.saved.voice.lang }).then((r) => {
      if (r === 'ready') useCoach.setState({ mic: 'ready' });
      else {
        useGame.getState().updateSaved((s) => ({ ...s, voice: { ...s.voice, listen: false } }));
        useCoach.setState({ mic: r === 'unsupported' ? 'unsupported' : 'blocked' });
      }
    });
  } else if (patch.listen === false) useCoach.setState({ mic: micSupport() === 'available' ? 'off' : 'unsupported' });
}

function testLlm(): void {
  const llm = useGame.getState().saved.llm as LlmSettings;
  useVoiceUi.setState({ llmTest: { state: 'testing' } });
  void testConnection(llm).then((r) =>
    useVoiceUi.setState({ llmTest: r.ok ? { state: 'ok', message: `Answered in ${r.ms} ms` } : { state: 'failed', message: String(r.reason) } }),
  );
}

const DEFAULT_MODELS = {
  builtin: defaultModel('builtin'),
  anthropic: defaultModel('anthropic'),
  openai: defaultModel('openai'),
  gemini: defaultModel('gemini'),
};

/** Everything the rail and the corner need from the voice side, read inside a component. */
export function voiceControls() {
  const ui = useVoiceUi();
  return {
    toggleListen,
    holdStart,
    holdEnd,
    onVoice,
    voices: ui.voices,
    playSample: (uri?: string) => {
      void coachSpeaker().playSample(uri ?? '', useGame.getState().mode);
    },
    llmTest: ui.llmTest,
    testLlm,
    callsThisHour: () => {
      try {
        return callsThisHour();
      } catch {
        return 0;
      }
    },
    defaultModels: DEFAULT_MODELS,
  };
}
