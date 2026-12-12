import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MOCK_MS_PER_SENTENCE,
  SAMPLE_LINE,
  TEXT_MS_PER_SENTENCE,
  VOICE_WAIT_MS,
  createSpeaker,
  pickVoice,
  rankVoices,
  voiceScore,
} from '../../src/coach/voice/speak';
import type { SynthLike, UtteranceLike, VoiceLike } from '../../src/coach/voice/speak';

const voice = (name: string, lang: string, localService: boolean, voiceURI = name): VoiceLike => ({
  name,
  lang,
  localService,
  voiceURI,
  default: false,
});

const VOICES: VoiceLike[] = [
  voice('Fred', 'en-US', true),
  voice('Thomas (Premium)', 'fr-FR', true),
  voice('Google US English', 'en-US', false),
  voice('Samantha', 'en-US', true),
  voice('Karen', 'en_AU', true),
  voice('Ava (Premium)', 'en-US', true),
  voice('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false),
];

class FakeUtterance implements UtteranceLike {
  voice: VoiceLike | null = null;
  lang = '';
  rate = 1;
  pitch = 1;
  volume = 1;
  onend: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  constructor(public text: string) {}
}

class FakeSynth implements SynthLike {
  utterances: FakeUtterance[] = [];
  log: string[] = [];
  listeners = new Set<() => void>();
  /** ms an utterance takes; null means it never ends on its own */
  speechMs: number | null = 400;
  constructor(public voices: VoiceLike[] = VOICES) {}
  speak(utterance: UtteranceLike): void {
    const u = utterance as FakeUtterance;
    this.utterances.push(u);
    this.log.push(`speak:${u.text}`);
    if (this.speechMs !== null) setTimeout(() => u.onend?.({}), this.speechMs);
  }
  cancel(): void {
    this.log.push('cancel');
  }
  getVoices(): VoiceLike[] {
    return this.voices;
  }
  addEventListener(_type: 'voiceschanged', listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'voiceschanged', listener: () => void): void {
    this.listeners.delete(listener);
  }
  fireVoicesChanged(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

const real = (synth: FakeSynth, extra: Partial<Parameters<typeof createSpeaker>[0]> = {}) =>
  createSpeaker({ mode: 'real', synth, Utterance: FakeUtterance, ...extra });

/** Settles a promise under fake timers and reports when it settled. */
function track(promise: Promise<void>) {
  const state = { done: false };
  void promise.then(() => (state.done = true));
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('voice ranking (DESIGN.md 7.4)', () => {
  it('scores Premium, Enhanced or Natural +3, on-device +2, a known name +1', () => {
    expect(voiceScore(voice('Ava (Premium)', 'en-US', true))).toBe(6);
    expect(voiceScore(voice('Samantha', 'en-US', true))).toBe(3);
    expect(voiceScore(voice('Fred', 'en-US', true))).toBe(2);
    expect(voiceScore(voice('Google US English', 'en-US', false))).toBe(0);
    expect(voiceScore(voice('Zoe', 'en-US', true, 'com.apple.voice.enhanced.en-US.Zoe'))).toBe(6);
  });

  it('keeps English voices only, best first, in the browser order on a tie', () => {
    expect(rankVoices(VOICES).map((v) => v.name)).toEqual([
      'Ava (Premium)',
      'Samantha',
      'Karen',
      'Microsoft Aria Online (Natural) - English (United States)',
      'Fred',
      'Google US English',
    ]);
  });

  it('takes the stored pick when it still exists', () => {
    expect(pickVoice(VOICES, 'Fred')?.name).toBe('Fred');
    expect(pickVoice(VOICES, 'Thomas (Premium)')?.name).toBe('Thomas (Premium)');
    expect(pickVoice(VOICES, 'gone')?.name).toBe('Ava (Premium)');
    expect(pickVoice([voice('Thomas', 'fr-FR', true)])).toBeNull();
  });
});

describe('speaking with speechSynthesis', () => {
  it('speaks one utterance per sentence with the best voice at Kid rate and pitch', async () => {
    const synth = new FakeSynth();
    const speaker = real(synth);
    const starts: string[] = [];
    const done = track(
      speaker.speak('Your knight is in danger. The queen can take it for free.', 'kid', {
        onSentenceStart: (index, sentence) => starts.push(`${index}:${sentence}`),
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(speaker.speaking).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(done.done).toBe(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(done.done).toBe(true);
    expect(speaker.speaking).toBe(false);
    expect(synth.utterances.map((u) => u.text)).toEqual(['Your knight is in danger.', 'The queen can take it for free.']);
    expect(synth.utterances.map((u) => [u.voice?.name, u.lang, u.rate, u.pitch])).toEqual([
      ['Ava (Premium)', 'en-US', 0.92, 1.05],
      ['Ava (Premium)', 'en-US', 0.92, 1.05],
    ]);
    expect(starts).toEqual(['0:Your knight is in danger.', '1:The queen can take it for free.']);
  });

  it('uses rate 1 and pitch 1 in Grown-Up Mode, scaled by the corner speed', async () => {
    const synth = new FakeSynth();
    const speaker = real(synth, { voiceURI: 'Samantha' });
    void speaker.speak('Nxe4 wins a knight.', 'grownup');
    await vi.advanceTimersByTimeAsync(0);
    expect(synth.utterances[0]).toMatchObject({ rate: 1, pitch: 1, voice: { name: 'Samantha' } });
    speaker.setRate(1.2);
    void speaker.speak('Then Nxe5.', 'grownup');
    await vi.advanceTimersByTimeAsync(0);
    expect(synth.utterances[1].rate).toBeCloseTo(1.2);
  });

  it('cancels before a new answer and settles the old one', async () => {
    const synth = new FakeSynth();
    const speaker = real(synth);
    const first = track(speaker.speak('One. Two.', 'kid'));
    await vi.advanceTimersByTimeAsync(100);
    synth.log.length = 0;
    const second = track(speaker.speak('Three.', 'kid'));
    await vi.advanceTimersByTimeAsync(0);
    expect(first.done).toBe(true);
    expect(synth.log).toEqual(['cancel', 'speak:Three.']);
    await vi.advanceTimersByTimeAsync(400);
    expect(second.done).toBe(true);
  });

  it('stop() silences speech and settles the answer at once', async () => {
    const synth = new FakeSynth();
    const speaker = real(synth);
    const answer = track(speaker.speak('One. Two.', 'kid'));
    await vi.advanceTimersByTimeAsync(100);
    speaker.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(answer.done).toBe(true);
    expect(speaker.speaking).toBe(false);
    expect(synth.log.at(-1)).toBe('cancel');
    await vi.advanceTimersByTimeAsync(2000);
    expect(synth.utterances).toHaveLength(1);
  });

  it('waits for voiceschanged when the voice list starts empty (trap 2)', async () => {
    const synth = new FakeSynth([]);
    const speaker = real(synth);
    const answer = track(speaker.speak('Your knight is safe.', 'kid'));
    await vi.advanceTimersByTimeAsync(500);
    expect(synth.utterances).toHaveLength(0);
    synth.voices = VOICES;
    synth.fireVoicesChanged();
    await vi.advanceTimersByTimeAsync(0);
    expect(synth.utterances[0]?.voice?.name).toBe('Ava (Premium)');
    await vi.advanceTimersByTimeAsync(400);
    expect(answer.done).toBe(true);
  });

  it('stop() during that first wait settles the answer at once and speaks nothing later', async () => {
    const synth = new FakeSynth([]);
    const speaker = real(synth);
    const answer = track(speaker.speak('Your knight is safe.', 'kid'));
    await vi.advanceTimersByTimeAsync(200);
    speaker.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(answer.done).toBe(true);
    synth.voices = VOICES;
    synth.fireVoicesChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(synth.utterances).toHaveLength(0);
  });

  it('shows text for 1.2 s a sentence when no voice arrives within 1.5 s, and waits only once', async () => {
    const synth = new FakeSynth([]);
    const speaker = real(synth);
    const answer = track(speaker.speak('One. Two.', 'kid'));
    await vi.advanceTimersByTimeAsync(VOICE_WAIT_MS + 2 * TEXT_MS_PER_SENTENCE - 1);
    expect(answer.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(answer.done).toBe(true);
    expect(synth.utterances).toHaveLength(0);

    const again = track(speaker.speak('Three.', 'kid'));
    await vi.advanceTimersByTimeAsync(TEXT_MS_PER_SENTENCE);
    expect(again.done).toBe(true);
  });

  it('keeps reading time when an utterance fails, and never waits forever for onend', async () => {
    const synth = new FakeSynth();
    synth.speechMs = null;
    const speaker = real(synth);
    const answer = track(speaker.speak('Your knight is safe.', 'kid'));
    await vi.advanceTimersByTimeAsync(0);
    synth.utterances[0].onerror?.({ error: 'synthesis-failed' });
    await vi.advanceTimersByTimeAsync(TEXT_MS_PER_SENTENCE - 1);
    expect(answer.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(answer.done).toBe(true);

    const stuck = track(speaker.speak('The queen can take it.', 'kid'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stuck.done).toBe(true);
  });

  it('unlock() speaks one silent empty utterance, once (trap 3)', () => {
    const synth = new FakeSynth();
    const speaker = real(synth);
    speaker.unlock();
    speaker.unlock();
    expect(synth.utterances.map((u) => [u.text, u.volume])).toEqual([['', 0]]);
  });

  it('lists English voices for the corner and plays a sample in the chosen one', async () => {
    const synth = new FakeSynth();
    const speaker = real(synth);
    const voices = await speaker.listVoices();
    expect(voices.map((v) => v.name)).toEqual(rankVoices(VOICES).map((v) => v.name));
    const sample = track(speaker.playSample('Karen'));
    await vi.advanceTimersByTimeAsync(0);
    expect(synth.utterances.map((u) => [u.text, u.voice?.name])).toEqual([
      ['Hello, I am Ollie.', 'Karen'],
    ]);
    await vi.advanceTimersByTimeAsync(800);
    expect(sample.done).toBe(true);
    expect(synth.utterances.map((u) => u.text).join(' ')).toBe(SAMPLE_LINE);
    expect(speaker.spoken).toEqual([]);
  });

  it('reports speaking changes so sounds can duck', async () => {
    const changes: boolean[] = [];
    const speaker = real(new FakeSynth(), { onSpeakingChange: (s) => changes.push(s) });
    void speaker.speak('Your knight is safe.', 'kid');
    await vi.advanceTimersByTimeAsync(400);
    expect(changes).toEqual([true, false]);
  });
});

describe('mock and none modes', () => {
  it('mock mode records every line, waits about 300 ms a sentence, and never touches speechSynthesis', async () => {
    const touched: PropertyKey[] = [];
    const watcher = new Proxy({}, { get: (_t, key) => (touched.push(key), undefined) });
    vi.stubGlobal('speechSynthesis', watcher);
    vi.stubGlobal('SpeechSynthesisUtterance', function NotAllowed() {
      throw new Error('mock mode built an utterance');
    });
    const speaker = createSpeaker({ mode: 'mock' });
    speaker.unlock();
    const starts: number[] = [];
    const first = track(speaker.speak('Hello. Which pieces do you want?', 'kid', { onSentenceStart: (i) => starts.push(i) }));
    await vi.advanceTimersByTimeAsync(2 * MOCK_MS_PER_SENTENCE - 1);
    expect(first.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(first.done).toBe(true);
    const second = track(speaker.speak('Your knight is safe.', 'kid'));
    await vi.advanceTimersByTimeAsync(MOCK_MS_PER_SENTENCE);
    expect(second.done).toBe(true);
    expect(speaker.spoken).toEqual(['Hello. Which pieces do you want?', 'Your knight is safe.']);
    expect(starts).toEqual([0, 1]);
    expect(await speaker.listVoices()).toEqual([]);
    expect(touched).toEqual([]);
  });

  it('none mode shows each sentence for 1.2 s and still records the line', async () => {
    const speaker = createSpeaker({ mode: 'none' });
    const answer = track(speaker.speak('One. Two.', 'kid'));
    await vi.advanceTimersByTimeAsync(2 * TEXT_MS_PER_SENTENCE - 1);
    expect(answer.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(answer.done).toBe(true);
    expect(speaker.spoken).toEqual(['One. Two.']);
  });

  it('real mode with no speechSynthesis behaves like no voice', async () => {
    const speaker = createSpeaker({ mode: 'real' });
    const answer = track(speaker.speak('Your knight is safe.', 'kid'));
    await vi.advanceTimersByTimeAsync(TEXT_MS_PER_SENTENCE);
    expect(answer.done).toBe(true);
  });

  it('remoteTts falls back to speechSynthesis cleanly when /api/speak returns 503', async () => {
    vi.stubGlobal('Audio', class FakeAudio {
      src = '';
      volume = 1;
      playbackRate = 1;
      currentTime = 0;
      duration = 1;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeupdate: (() => void) | null = null;
      pause() {}
      play() { return Promise.resolve(); }
    });
    const fetch503 = vi.fn(async () => new Response('{"error":"not-configured"}', { status: 503 }));
    vi.stubGlobal('fetch', fetch503);
    const synth = new FakeSynth();
    const speaker = real(synth, { remoteTts: true });
    const first = track(speaker.speak('Your knight is safe.', 'kid'));
    await vi.advanceTimersByTimeAsync(500);
    expect(first.done).toBe(true);
    expect(synth.utterances).toHaveLength(1);
    expect(fetch503).toHaveBeenCalledTimes(1);

    // Second call skips /api/speak for the rest of the session.
    const second = track(speaker.speak('Your queen is safe.', 'kid'));
    await vi.advanceTimersByTimeAsync(500);
    expect(second.done).toBe(true);
    expect(synth.utterances).toHaveLength(2);
    expect(fetch503).toHaveBeenCalledTimes(1);
  });
});
