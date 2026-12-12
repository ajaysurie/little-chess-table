// Listening (DESIGN.md 7.3, trap 4). Off until a grown-up turns on "Ollie can listen". Recognition can be
// missing, blocked or broken (often inside an installed home-screen app), so every failure resolves to a
// result the coach can fall back from; nothing here throws or logs. No audio is kept.

export type MicSupport = 'unsupported' | 'available';
/** unheard: say "I did not hear you" and open the tiles. blocked: turn listening off. network: tiles, no line. */
export type ListenError = 'unheard' | 'blocked' | 'network';
export type ListenResult = { ok: true; alternatives: string[] } | { ok: false; error: ListenError };
/** What the one-second test listen found, in the microphone states of DESIGN.md 9.3. */
export type TestListenResult = 'ready' | 'blocked' | 'unsupported';

// The DOM lib has no SpeechRecognition types, so these describe the parts this module uses.
export interface RecognitionAlternativeLike {
  readonly transcript: string;
}
export interface RecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: RecognitionAlternativeLike | undefined;
}
export interface RecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: RecognitionResultLike | undefined;
}
export interface RecognitionEventLike {
  readonly resultIndex: number;
  readonly results: RecognitionResultListLike;
}
export interface RecognitionErrorEventLike {
  readonly error: string;
}
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: RecognitionErrorEventLike) => void) | null;
  onend: ((event: unknown) => void) | null;
  onaudiostart: ((event: unknown) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionConstructor = new () => RecognitionLike;

export interface ListenerOptions {
  /** recognition language, default 'en-US' (the corner can change it) */
  lang?: string;
  /** listening ends on its own after this long, default 8 s */
  capMs?: number;
  /** defaults to window.SpeechRecognition || window.webkitSpeechRecognition */
  Recognition?: RecognitionConstructor;
}

export interface ListenCallbacks {
  /** the microphone is capturing (for the Listening state of the button) */
  onOpen?: () => void;
  /** words so far; Grown-Up Mode may show them, Kid Mode never shows raw text */
  onInterim?: (text: string) => void;
}

export interface Listener {
  /** true from start() until its result is ready */
  readonly listening: boolean;
  lang: string;
  /** starts listening; resolves once with what was heard, or why nothing was */
  start(callbacks?: ListenCallbacks): Promise<ListenResult>;
  /** the button was released: finish and deliver what was heard */
  stop(): void;
  /** drop this listen; its start() resolves as 'unheard' */
  abort(): void;
}

export const LISTEN_LANG = 'en-US';
export const LISTEN_CAP_MS = 8000;
export const TEST_LISTEN_MS = 1000;
/** The test waits this long for the grown-up to answer the browser's microphone prompt. */
export const TEST_LISTEN_CAP_MS = 15_000;
/** After stop(), wait this long for the recognizer to end before answering with what we have. */
const END_WAIT_MS = 1500;
const MAX_ALTERNATIVES = 3;

/** The browser's recognizer, prefixed or not. */
export function recognitionConstructor(): RecognitionConstructor | undefined {
  try {
    const scope = globalThis as unknown as {
      SpeechRecognition?: RecognitionConstructor;
      webkitSpeechRecognition?: RecognitionConstructor;
    };
    return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  } catch {
    return undefined;
  }
}

export function micSupport(Recognition: RecognitionConstructor | undefined = recognitionConstructor()): MicSupport {
  return typeof Recognition === 'function' ? 'available' : 'unsupported';
}

/** DESIGN.md 7.3 error mapping. Codes the spec does not list fall back to the tiles with no line. */
export function mapListenError(code: string): ListenError {
  switch (code) {
    case 'no-speech':
    case 'aborted':
      return 'unheard';
    case 'not-allowed':
    case 'service-not-allowed':
    case 'audio-capture':
    case 'language-not-supported':
      return 'blocked';
    default:
      return 'network';
  }
}

interface Session {
  stop(): void;
  abort(): void;
}

export function createListener(options: ListenerOptions = {}): Listener {
  let lang = options.lang ?? LISTEN_LANG;
  const capMs = options.capMs ?? LISTEN_CAP_MS;
  let session: Session | null = null;

  return {
    get listening() {
      return session !== null;
    },
    get lang() {
      return lang;
    },
    set lang(next: string) {
      lang = next;
    },
    start(callbacks = {}) {
      session?.abort();
      const Recognition = options.Recognition ?? recognitionConstructor();
      if (!Recognition) return Promise.resolve<ListenResult>({ ok: false, error: 'blocked' });

      return new Promise<ListenResult>((resolve) => {
        let recognition: RecognitionLike | null = null;
        let finals: string[] = [];
        let lastInterim = '';
        let error: ListenError | null = null;
        let settled = false;
        let endTimer: ReturnType<typeof setTimeout> | undefined;

        const settle = (result: ListenResult): void => {
          if (settled) return;
          settled = true;
          clearTimeout(capTimer);
          clearTimeout(endTimer);
          if (recognition) {
            recognition.onresult = null;
            recognition.onerror = null;
            recognition.onend = null;
            recognition.onaudiostart = null;
          }
          if (session === current) session = null;
          resolve(result);
        };
        const finish = (): void => {
          if (finals.length > 0) return settle({ ok: true, alternatives: finals });
          if (error === 'blocked') return settle({ ok: false, error });
          // Some recognizers end without a final result; the last words heard beat "I did not hear you".
          if (lastInterim) return settle({ ok: true, alternatives: [lastInterim] });
          settle({ ok: false, error: error ?? 'unheard' });
        };
        const release = (): void => {
          try {
            recognition?.abort();
          } catch {
            // already released
          }
        };
        const current: Session = {
          stop() {
            if (settled) return;
            try {
              recognition?.stop();
            } catch {
              return finish();
            }
            clearTimeout(endTimer);
            endTimer = setTimeout(finish, END_WAIT_MS);
          },
          abort() {
            if (settled) return;
            settle({ ok: false, error: 'unheard' });
            release();
          },
        };
        session = current;
        const capTimer = setTimeout(() => current.stop(), capMs);

        try {
          recognition = new Recognition();
          recognition.lang = lang;
          recognition.interimResults = true;
          recognition.maxAlternatives = MAX_ALTERNATIVES;
          recognition.continuous = false;
          recognition.onresult = (event) => {
            for (let i = event.resultIndex; i < event.results.length; i += 1) {
              const result = event.results[i];
              if (!result) continue;
              const texts = alternativesOf(result);
              if (result.isFinal && texts.length > 0) finals = texts;
              else if (!result.isFinal && texts[0]) {
                lastInterim = texts[0];
                notify(() => callbacks.onInterim?.(texts[0]));
              }
            }
            if (finals.length > 0) {
              finish();
              release();
            }
          };
          recognition.onerror = (event) => {
            error = mapListenError(String(event?.error ?? ''));
            finish();
          };
          recognition.onend = () => finish();
          recognition.onaudiostart = () => notify(() => callbacks.onOpen?.());
          recognition.start();
        } catch {
          // Missing, blocked or broken (trap 4): find out by trying, then fall back to the tiles.
          settle({ ok: false, error: 'blocked' });
        }
      });
    },
    stop() {
      session?.stop();
    },
    abort() {
      session?.abort();
    },
  };
}

/**
 * The one-second listen run when a grown-up turns on "Ollie can listen", so the browser's microphone
 * prompt appears in front of the grown-up and not in the middle of the player's game. The second starts when the
 * microphone opens, so the time spent answering the prompt does not count.
 */
export async function testListen(options: ListenerOptions = {}): Promise<TestListenResult> {
  try {
    const Recognition = options.Recognition ?? recognitionConstructor();
    if (!Recognition) return 'unsupported';
    const listener = createListener({ ...options, Recognition, capMs: TEST_LISTEN_CAP_MS });
    let opened = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await listener.start({
      onOpen: () => {
        if (opened) return;
        opened = true;
        timer = setTimeout(() => listener.stop(), TEST_LISTEN_MS);
      },
    });
    clearTimeout(timer);
    if (!result.ok && result.error === 'blocked') return 'blocked';
    return opened ? 'ready' : 'blocked';
  } catch {
    return 'blocked';
  }
}

function alternativesOf(result: RecognitionResultLike): string[] {
  const texts: string[] = [];
  for (let j = 0; j < result.length && texts.length < MAX_ALTERNATIVES; j += 1) {
    const text = result[j]?.transcript?.trim();
    if (text && !texts.some((t) => t.toLowerCase() === text.toLowerCase())) texts.push(text);
  }
  return texts;
}

function notify(callback: () => void): void {
  try {
    callback();
  } catch {
    // a listener's failure is not the recognizer's
  }
}
