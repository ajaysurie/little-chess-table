// Ollie's voice (DESIGN.md 7.4, traps 2 and 3). Every Kid Mode line is spoken and shown; this module only
// speaks. Three modes: 'real' uses speechSynthesis, 'mock' records lines for tests and only waits, 'none'
// behaves as if no voice exists (text timing only). Nothing here throws or logs.
import type { Mode } from '../types';
import { splitSentences } from '../llm/checks';

export type SpeakerMode = 'real' | 'mock' | 'none';

/** The parts of a SpeechSynthesisVoice this module reads. */
export interface VoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

/** A plain copy of a voice for the Grown-Up corner's list. */
export type VoiceInfo = VoiceLike;

/** The parts of a SpeechSynthesisUtterance this module sets. */
export interface UtteranceLike {
  text: string;
  voice: VoiceLike | null;
  lang: string;
  rate: number;
  pitch: number;
  volume: number;
  onend: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

/** The parts of window.speechSynthesis this module uses. */
export interface SynthLike {
  speak(utterance: UtteranceLike): void;
  cancel(): void;
  getVoices(): VoiceLike[];
  addEventListener?(type: 'voiceschanged', listener: () => void): void;
  removeEventListener?(type: 'voiceschanged', listener: () => void): void;
}

export interface SpeakOptions {
  /** called as each sentence begins, with its index and text */
  onSentenceStart?: (index: number, sentence: string) => void;
}

export interface SpeakerOptions {
  mode: SpeakerMode;
  /** the grown-up's stored voice pick; overrides the ranking when that voice exists */
  voiceURI?: string;
  /** the corner's speed setting, multiplied into the mode's rate (default 1) */
  rate?: number;
  /** told when speaking starts and stops, so sounds can drop to 35% */
  onSpeakingChange?: (speaking: boolean) => void;
  /** defaults to window.speechSynthesis */
  synth?: SynthLike;
  /** defaults to window.SpeechSynthesisUtterance */
  Utterance?: new (text: string) => UtteranceLike;
}

export interface Speaker {
  readonly mode: SpeakerMode;
  /** true from the start of speak() until its promise settles */
  readonly speaking: boolean;
  /** every line passed to speak(), oldest first (the app copies it to window.__sct.spoken) */
  readonly spoken: string[];
  /** call inside the first user gesture: iOS speaks nothing until speech starts in a gesture */
  unlock(): void;
  /** stops any speech, then speaks one utterance per sentence; resolves when done or interrupted */
  speak(text: string, mode: Mode, opts?: SpeakOptions): Promise<void>;
  stop(): void;
  /** every English voice, best first */
  listVoices(): Promise<VoiceInfo[]>;
  /** speaks a short sample in that voice, at Kid Mode's rate unless told otherwise */
  playSample(voiceURI: string, mode?: Mode): Promise<void>;
  setVoice(voiceURI: string | undefined): void;
  setRate(rate: number): void;
}

/** Rate and pitch per mode (DESIGN.md 7.4). */
export const VOICE_SETTINGS: Readonly<Record<Mode, { rate: number; pitch: number }>> = {
  kid: { rate: 0.92, pitch: 1.05 },
  grownup: { rate: 1, pitch: 1 },
};
/** With no voice, each sentence stays up at least this long. */
export const TEXT_MS_PER_SENTENCE = 1200;
export const MOCK_MS_PER_SENTENCE = 300;
/** getVoices() is empty at first; wait this long for voiceschanged, once (trap 2). */
export const VOICE_WAIT_MS = 1500;
export const SAMPLE_LINE = 'Hello, I am Ollie. Shall we look at the board together?';

const PREFERRED_NAMES = new Set(['ava', 'zoe', 'samantha', 'serena', 'karen', 'moira']);
const SPOKEN_KEPT = 500;

/**
 * The 7.4 score: Premium, Enhanced or Natural +3, on the device +2, a known good name +1. Apple can carry
 * the quality in the voiceURI only (com.apple.voice.premium.en-US.Ava), so the URI counts for the +3 too.
 */
export function voiceScore(voice: VoiceLike): number {
  let score = 0;
  if (/premium|enhanced|natural/i.test(`${voice.name} ${voice.voiceURI}`)) score += 3;
  if (voice.localService) score += 2;
  const firstWord = voice.name.replace(/\(.*?\)/g, ' ').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (PREFERRED_NAMES.has(firstWord)) score += 1;
  return score;
}

/** English voices only, best first; equal scores keep the browser's order. */
export function rankVoices(voices: readonly VoiceLike[]): VoiceLike[] {
  return voices
    .filter((voice) => /^en(?:[-_]|$)/i.test(voice.lang))
    .map((voice, index) => ({ voice, index, score: voiceScore(voice) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.voice);
}

/** The stored pick when it still exists, else the best English voice, else null. */
export function pickVoice(voices: readonly VoiceLike[], voiceURI?: string): VoiceLike | null {
  const stored = voiceURI ? voices.find((voice) => voice.voiceURI === voiceURI) : undefined;
  return stored ?? rankVoices(voices)[0] ?? null;
}

interface Run {
  cancelled: boolean;
  /** ends the current wait early */
  wake: () => void;
}

export function createSpeaker(options: SpeakerOptions): Speaker {
  const { mode } = options;
  const browser = mode === 'real' ? browserSpeech() : {};
  const synth = mode === 'real' ? (options.synth ?? browser.synth) : undefined;
  const Utterance = mode === 'real' ? (options.Utterance ?? browser.Utterance) : undefined;
  const spoken: string[] = [];
  let voiceURI = options.voiceURI;
  let rateScale = clampRate(options.rate ?? 1);
  let current: Run | null = null;
  let speaking = false;
  let unlocked = false;
  let waitedForVoices = false;
  let voiceWait: Promise<VoiceLike[]> | null = null;

  function setSpeaking(next: boolean): void {
    if (next === speaking) return;
    speaking = next;
    try {
      options.onSpeakingChange?.(next);
    } catch {
      // a listener's failure is not the speaker's
    }
  }

  function voicesNow(): VoiceLike[] {
    try {
      return synth ? [...synth.getVoices()] : [];
    } catch {
      return [];
    }
  }

  /** The voices, waiting once for voiceschanged (up to 1.5 s) when the list starts empty. */
  function loadVoices(): Promise<VoiceLike[]> {
    const voices = voicesNow();
    if (voices.length > 0 || waitedForVoices || !synth) return Promise.resolve(voices);
    voiceWait ??= new Promise<VoiceLike[]>((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        try {
          synth.removeEventListener?.('voiceschanged', finish);
        } catch {
          // nothing to undo
        }
        waitedForVoices = true;
        voiceWait = null;
        resolve(voicesNow());
      };
      const timer = setTimeout(finish, VOICE_WAIT_MS);
      try {
        synth.addEventListener?.('voiceschanged', finish);
      } catch {
        // the timer still ends the wait
      }
    });
    return voiceWait;
  }

  /** Stops whatever is running and starts a new run. */
  function begin(): Run {
    interrupt();
    const run: Run = { cancelled: false, wake: () => {} };
    current = run;
    return run;
  }

  function interrupt(): void {
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // already silent
      }
    }
    if (current) {
      current.cancelled = true;
      current.wake();
      current = null;
    }
    setSpeaking(false);
  }

  function pause(run: Run, ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (run.cancelled) return resolve();
      const done = (): void => {
        clearTimeout(timer);
        run.wake = () => {};
        resolve();
      };
      const timer = setTimeout(done, ms);
      run.wake = done;
    });
  }

  async function showOnly(run: Run, sentences: string[], msEach: number, opts: SpeakOptions): Promise<void> {
    for (const [index, sentence] of sentences.entries()) {
      if (run.cancelled) return;
      notify(opts, index, sentence);
      await pause(run, msEach);
    }
  }

  function sayOne(run: Run, sentence: string, voice: VoiceLike, coachMode: Mode): Promise<void> {
    return new Promise((resolve) => {
      if (run.cancelled || !synth || !Utterance) return resolve();
      const { rate, pitch } = VOICE_SETTINGS[coachMode];
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        run.wake = () => {};
        resolve();
      };
      // A failed utterance still leaves the sentence up for reading time.
      const readInstead = (): void => {
        if (run.cancelled) return finish();
        clearTimeout(watchdog);
        watchdog = setTimeout(finish, TEXT_MS_PER_SENTENCE);
      };
      // iOS sometimes never fires onend; never let the coach wait forever.
      let watchdog = setTimeout(finish, 2000 + (sentence.length * 110) / (rate * rateScale));
      run.wake = finish;
      try {
        const utterance = new Utterance(sentence);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = clampRate(rate * rateScale);
        utterance.pitch = pitch;
        utterance.volume = 1;
        utterance.onend = finish;
        utterance.onerror = readInstead;
        synth.speak(utterance);
      } catch {
        readInstead();
      }
    });
  }

  async function sayAll(run: Run, sentences: string[], voice: VoiceLike, coachMode: Mode, opts: SpeakOptions): Promise<void> {
    for (const [index, sentence] of sentences.entries()) {
      if (run.cancelled) return;
      notify(opts, index, sentence);
      await sayOne(run, sentence, voice, coachMode);
    }
  }

  /** The voices, or null as soon as the run is stopped during the wait. */
  function voicesFor(run: Run): Promise<VoiceLike[] | null> {
    return Promise.race([
      loadVoices(),
      new Promise<null>((resolve) => {
        run.wake = () => resolve(null);
      }),
    ]);
  }

  async function speakWith(run: Run, text: string, coachMode: Mode, opts: SpeakOptions, chosen?: string): Promise<void> {
    try {
      const sentences = splitSentences(text);
      if (sentences.length === 0) return;
      setSpeaking(true);
      if (mode === 'mock') return await showOnly(run, sentences, MOCK_MS_PER_SENTENCE, opts);
      if (!synth || !Utterance) return await showOnly(run, sentences, TEXT_MS_PER_SENTENCE, opts);
      const voices = await voicesFor(run);
      if (!voices || run.cancelled) return;
      const voice = pickVoice(voices, chosen);
      if (!voice) return await showOnly(run, sentences, TEXT_MS_PER_SENTENCE, opts);
      await sayAll(run, sentences, voice, coachMode, opts);
    } finally {
      if (current === run) {
        current = null;
        setSpeaking(false);
      }
    }
  }

  const speaker: Speaker = {
    mode,
    get speaking() {
      return speaking;
    },
    spoken,
    unlock() {
      if (unlocked || !synth || !Utterance) return;
      unlocked = true;
      try {
        // An empty utterance spoken inside the gesture opens speech for the session (trap 3).
        const utterance = new Utterance('');
        utterance.volume = 0;
        synth.speak(utterance);
      } catch {
        // speech stays text-only
      }
      void loadVoices();
    },
    async speak(text, coachMode, opts = {}) {
      try {
        spoken.push(text);
        if (spoken.length > SPOKEN_KEPT) spoken.splice(0, spoken.length - SPOKEN_KEPT);
        await speakWith(begin(), text, coachMode, opts, voiceURI);
      } catch {
        // never throw
      }
    },
    stop() {
      interrupt();
    },
    async listVoices() {
      try {
        return rankVoices(await loadVoices()).map((voice) => ({
          voiceURI: voice.voiceURI,
          name: voice.name,
          lang: voice.lang,
          localService: voice.localService,
          default: voice.default,
        }));
      } catch {
        return [];
      }
    },
    async playSample(sampleURI, coachMode = 'kid') {
      try {
        if (mode !== 'real') return;
        const run = begin();
        const voices = await voicesFor(run);
        if (!voices || run.cancelled || !voices.some((voice) => voice.voiceURI === sampleURI)) {
          if (current === run) current = null;
          return;
        }
        await speakWith(run, SAMPLE_LINE, coachMode, {}, sampleURI);
      } catch {
        // never throw
      }
    },
    setVoice(next) {
      voiceURI = next;
    },
    setRate(next) {
      rateScale = clampRate(next);
    },
  };

  // Start loading voices now so they are ready by the first answer.
  if (synth) void loadVoices();
  return speaker;
}

function notify(opts: SpeakOptions, index: number, sentence: string): void {
  try {
    opts.onSentenceStart?.(index, sentence);
  } catch {
    // a listener's failure is not the speaker's
  }
}

function clampRate(rate: number): number {
  return Number.isFinite(rate) ? Math.min(2, Math.max(0.5, rate)) : 1;
}

/** The browser's speech objects, typed down to what this module uses. */
function browserSpeech(): { synth?: SynthLike; Utterance?: new (text: string) => UtteranceLike } {
  try {
    const scope = globalThis as unknown as {
      speechSynthesis?: SynthLike;
      SpeechSynthesisUtterance?: new (text: string) => UtteranceLike;
    };
    return { synth: scope.speechSynthesis, Utterance: scope.SpeechSynthesisUtterance };
  } catch {
    return {};
  }
}
