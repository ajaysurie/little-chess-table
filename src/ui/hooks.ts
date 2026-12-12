// Small hooks shared by the rail and the corner: exit animations, the last shown value, element sizes.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { motionPrefs } from '../board/motion';

/**
 * Keeps something mounted while it plays its exit animation. Entry animations run as CSS keyframes on
 * mount; `exiting` adds the class that plays the exit, and the element unmounts `exitMs` later.
 */
export function usePresence(visible: boolean, exitMs: number): { mounted: boolean; exiting: boolean } {
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    if (visible || !mounted) return;
    const quick = motionPrefs.fast || motionPrefs.reduced;
    const t = setTimeout(() => setMounted(false), quick ? 0 : exitMs);
    return () => clearTimeout(t);
  }, [visible, mounted, exitMs]);
  return { mounted: visible || mounted, exiting: !visible && mounted };
}

/** The last value that was not null, so content stays readable while it fades away. */
export function useLastValue<T>(value: T | null | undefined): T | null {
  const last = useRef<T | null>(value ?? null);
  if (value !== null && value !== undefined) last.current = value;
  return last.current;
}

/**
 * The layout height of an element. Measured after every render before paint, so a parent can place
 * things around it in the same frame, and watched with a ResizeObserver for later changes such as a
 * font finishing loading.
 */
export function useHeight(ref: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    setHeight((prev) => (prev === h ? prev : h));
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      setHeight((prev) => (prev === h ? prev : h));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return height;
}

/** True for `ms` after `key` changes to a new truthy value (a glint, a bounce: one play per key). */
export function useBlip(key: number | string | null | undefined, ms: number): boolean {
  const [on, setOn] = useState(false);
  const first = useRef(key);
  useEffect(() => {
    if (key === first.current || key === null || key === undefined) return;
    first.current = key;
    setOn(true);
    const t = setTimeout(() => setOn(false), motionPrefs.fast ? 0 : ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return on;
}

/**
 * Steps a single line of text down from `max` to `min` pixels until it fits its box (a long opponent
 * name beside the knob). Measures again when the text or the box changes and when the fonts load.
 */
export function useFitFont(ref: RefObject<HTMLElement | null>, text: string, max: number, min: number): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    const fit = () => {
      if (!live) return;
      let size = max;
      el.style.fontSize = `${size}px`;
      while (size > min && el.scrollWidth > el.clientWidth + 0.5) {
        size -= 1;
        el.style.fontSize = `${size}px`;
      }
    };
    let raf = 0;
    const scheduleFit = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        fit();
      });
    };
    fit();
    void document.fonts?.ready.then(scheduleFit);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleFit);
    ro?.observe(el);
    return () => {
      live = false;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [ref, text, max, min]);
}
