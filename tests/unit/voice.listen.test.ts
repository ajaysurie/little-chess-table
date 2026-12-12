import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LISTEN_CAP_MS,
  TEST_LISTEN_CAP_MS,
  TEST_LISTEN_MS,
  createListener,
  mapListenError,
  micSupport,
  testListen,
} from '../../src/coach/voice/listen';
import type {
  ListenResult,
  RecognitionErrorEventLike,
  RecognitionEventLike,
  RecognitionLike,
} from '../../src/coach/voice/listen';

class FakeRecognition implements RecognitionLike {
  static all: FakeRecognition[] = [];
  static failStart = false;
  lang = '';
  interimResults = false;
  maxAlternatives = 1;
  continuous = true;
  onresult: ((event: RecognitionEventLike) => void) | null = null;
  onerror: ((event: RecognitionErrorEventLike) => void) | null = null;
  onend: ((event: unknown) => void) | null = null;
  onaudiostart: ((event: unknown) => void) | null = null;
  calls: string[] = [];
  constructor() {
    FakeRecognition.all.push(this);
  }
  start(): void {
    if (FakeRecognition.failStart) throw new DOMException('not allowed here', 'NotAllowedError');
    this.calls.push('start');
  }
  stop(): void {
    this.calls.push('stop');
  }
  abort(): void {
    this.calls.push('abort');
  }
  /** One result with up to three alternatives, as a browser reports it. */
  hear(alternatives: string[], isFinal: boolean): void {
    const result = Object.assign(
      alternatives.map((transcript) => ({ transcript })),
      { isFinal },
    );
    this.onresult?.({ resultIndex: 0, results: [result] });
  }
  fail(code: string): void {
    this.onerror?.({ error: code });
    this.onend?.({});
  }
  static get last(): FakeRecognition {
    return FakeRecognition.all[FakeRecognition.all.length - 1];
  }
}

function track(promise: Promise<ListenResult>) {
  const state: { result?: ListenResult } = {};
  void promise.then((result) => (state.result = result));
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeRecognition.all = [];
  FakeRecognition.failStart = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('support', () => {
  it('is unsupported without either recognizer and available with the webkit one', () => {
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    expect(micSupport()).toBe('unsupported');
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    expect(micSupport()).toBe('available');
  });
});

describe('error mapping (DESIGN.md 7.3)', () => {
  it.each([
    ['no-speech', 'unheard'],
    ['aborted', 'unheard'],
    ['not-allowed', 'blocked'],
    ['service-not-allowed', 'blocked'],
    ['audio-capture', 'blocked'],
    ['network', 'network'],
  ] as const)('maps %s to %s', async (code, expected) => {
    expect(mapListenError(code)).toBe(expected);
    const listener = createListener({ Recognition: FakeRecognition });
    const heard = listener.start();
    FakeRecognition.last.fail(code);
    await expect(heard).resolves.toEqual({ ok: false, error: expected });
    expect(listener.listening).toBe(false);
  });

  it('falls back to the tiles with no line for codes the spec does not list', () => {
    expect(mapListenError('bad-grammar')).toBe('network');
    expect(mapListenError('something-new')).toBe('network');
  });

  it('reports a recognizer that cannot start as blocked (trap 4)', async () => {
    FakeRecognition.failStart = true;
    await expect(createListener({ Recognition: FakeRecognition }).start()).resolves.toEqual({
      ok: false,
      error: 'blocked',
    });
  });
});

describe('listening', () => {
  it('starts with the 7.3 settings and a changeable language', () => {
    const listener = createListener({ Recognition: FakeRecognition });
    void listener.start();
    expect(FakeRecognition.last).toMatchObject({
      lang: 'en-US',
      interimResults: true,
      maxAlternatives: 3,
      continuous: false,
      calls: ['start'],
    });
    listener.abort();
    listener.lang = 'en-GB';
    void listener.start();
    expect(FakeRecognition.last.lang).toBe('en-GB');
  });

  it('gives every alternative of the final result and releases the microphone', async () => {
    const listener = createListener({ Recognition: FakeRecognition });
    const interim: string[] = [];
    const heard = listener.start({ onInterim: (text) => interim.push(text) });
    expect(listener.listening).toBe(true);
    FakeRecognition.last.hear(['is my'], false);
    // maxAlternatives is 3; repeats and spaces are cleaned up.
    FakeRecognition.last.hear([' is my night safe ', 'is my knight safe', 'Is my night safe'], true);
    await expect(heard).resolves.toEqual({ ok: true, alternatives: ['is my night safe', 'is my knight safe'] });
    expect(interim).toEqual(['is my']);
    expect(FakeRecognition.last.calls).toContain('abort');
    expect(listener.listening).toBe(false);
  });

  it('stop() on release lets the final result arrive', async () => {
    const listener = createListener({ Recognition: FakeRecognition });
    const heard = track(listener.start());
    await vi.advanceTimersByTimeAsync(1200);
    listener.stop();
    expect(FakeRecognition.last.calls).toEqual(['start', 'stop']);
    FakeRecognition.last.hear(['what can i take'], true);
    await vi.advanceTimersByTimeAsync(0);
    expect(heard.result).toEqual({ ok: true, alternatives: ['what can i take'] });
  });

  it('uses the last words heard when the recognizer ends without a final result', async () => {
    const listener = createListener({ Recognition: FakeRecognition });
    const heard = listener.start();
    FakeRecognition.last.hear(['give me a hint'], false);
    FakeRecognition.last.onend?.({});
    await expect(heard).resolves.toEqual({ ok: true, alternatives: ['give me a hint'] });
  });

  it('answers "unheard" when the recognizer never ends after release', async () => {
    const listener = createListener({ Recognition: FakeRecognition });
    const heard = track(listener.start());
    listener.stop();
    await vi.advanceTimersByTimeAsync(1499);
    expect(heard.result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(heard.result).toEqual({ ok: false, error: 'unheard' });
  });

  it('stops by itself after 8 s', async () => {
    const listener = createListener({ Recognition: FakeRecognition });
    void listener.start();
    await vi.advanceTimersByTimeAsync(LISTEN_CAP_MS - 1);
    expect(FakeRecognition.last.calls).toEqual(['start']);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeRecognition.last.calls).toEqual(['start', 'stop']);
  });

  it('abort() drops the listen as unheard, and a new start() drops the old one', async () => {
    const listener = createListener({ Recognition: FakeRecognition });
    const first = listener.start();
    const second = listener.start();
    await expect(first).resolves.toEqual({ ok: false, error: 'unheard' });
    listener.abort();
    await expect(second).resolves.toEqual({ ok: false, error: 'unheard' });
    expect(FakeRecognition.all.map((r) => r.calls)).toEqual([
      ['start', 'abort'],
      ['start', 'abort'],
    ]);
  });
});

describe('the one-second test listen', () => {
  it('is ready when the microphone opens, and stops one second later', async () => {
    const result = track(testListen({ Recognition: FakeRecognition }) as Promise<never>);
    await vi.advanceTimersByTimeAsync(5000); // the grown-up reads the browser's prompt
    FakeRecognition.last.onaudiostart?.({});
    await vi.advanceTimersByTimeAsync(TEST_LISTEN_MS);
    expect(FakeRecognition.last.calls).toEqual(['start', 'stop']);
    FakeRecognition.last.fail('no-speech');
    await vi.advanceTimersByTimeAsync(0);
    expect(result.result).toBe('ready');
  });

  it('is blocked when the grown-up says no, or when the microphone never opens', async () => {
    const denied = testListen({ Recognition: FakeRecognition });
    FakeRecognition.last.fail('not-allowed');
    await expect(denied).resolves.toBe('blocked');

    const silent = track(testListen({ Recognition: FakeRecognition }) as Promise<never>);
    await vi.advanceTimersByTimeAsync(TEST_LISTEN_CAP_MS);
    FakeRecognition.last.onend?.({});
    await vi.advanceTimersByTimeAsync(0);
    expect(silent.result).toBe('blocked');
  });

  it('is unsupported without a recognizer', async () => {
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    await expect(testListen()).resolves.toBe('unsupported');
  });
});
