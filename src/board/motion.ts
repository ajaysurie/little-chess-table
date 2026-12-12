// Motion preferences read once at start: test fast mode (DESIGN.md 9.5: `?test=1&fast=1` makes springs
// finish in one frame) and the system's reduced-motion setting (3.7: glides become 120 ms fades).

export const motionPrefs = {
  /** springs and tweens finish on the next frame */
  fast: false,
  /** prefers-reduced-motion: glides become short fades, the wobble one slow tilt */
  reduced: false,
};

let started = false;

/** Reads the URL and the media query. Safe to call more than once and outside a browser. */
export function initMotionPrefs(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  const params = new URLSearchParams(window.location.search);
  motionPrefs.fast = params.get('test') === '1' && params.get('fast') === '1';
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (mq) {
    motionPrefs.reduced = mq.matches;
    mq.addEventListener?.('change', (e) => {
      motionPrefs.reduced = e.matches;
    });
  }
}

export function setFastMotion(on: boolean): void {
  motionPrefs.fast = on;
}
