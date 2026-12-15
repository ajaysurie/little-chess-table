// Live layout (DESIGN.md 2.2, 9.7 traps 5 and 6): 100dvh height, safe-area insets, recomputed on
// resize, orientationchange and visual viewport changes.
import { useEffect, useState } from 'react';
import { computeLayout } from './computeLayout';
import type { Insets, Layout } from './computeLayout';

let probe: HTMLDivElement | null = null;

/** A hidden fixed element that measures 100dvh and env(safe-area-inset-*). */
function getProbe(): HTMLDivElement {
  if (probe && probe.isConnected) return probe;
  probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'width:0',
    'height:100vh',
    'height:100dvh',
    'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)',
    'box-sizing:content-box',
    'visibility:hidden',
    'pointer-events:none',
  ].join(';');
  document.body.appendChild(probe);
  return probe;
}

export interface ViewportReading {
  width: number;
  height: number;
  insets: Insets;
}

export function readViewport(): ViewportReading {
  const el = getProbe();
  const cs = getComputedStyle(el);
  const insets: Insets = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
  const dvh = parseFloat(cs.height);
  // WebKit can keep both dvh and clientHeight at their old size when the URL bar moves.
  // Require agreement with innerHeight so pinch zoom and the soft keyboard don't rescale the board.
  const vv = window.visualViewport;
  const visible = vv?.scale === 1 && Math.round(vv.height) === window.innerHeight;
  const height = visible || !Number.isFinite(dvh) || dvh <= 0 ? window.innerHeight : Math.round(dvh);
  const width = Math.round(document.documentElement.clientWidth || window.innerWidth);
  return { width, height, insets };
}

function sameReading(a: Layout, b: ViewportReading): boolean {
  return (
    a.viewport.width === b.width &&
    a.viewport.height === b.height &&
    a.insets.top === b.insets.top &&
    a.insets.right === b.insets.right &&
    a.insets.bottom === b.insets.bottom &&
    a.insets.left === b.insets.left
  );
}

export function useLayout(): Layout {
  const [layout, setLayout] = useState<Layout>(() => {
    const r = readViewport();
    return computeLayout(r.width, r.height, r.insets);
  });

  useEffect(() => {
    let frame = 0;
    const update = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const r = readViewport();
        setLayout((prev) => (sameReading(prev, r) ? prev : computeLayout(r.width, r.height, r.insets)));
      });
    };
    // Safari can settle the dynamic viewport after the last toolbar resize event.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(getProbe());
    const vv = window.visualViewport;
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    vv?.addEventListener('resize', update);
    update();
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      vv?.removeEventListener('resize', update);
    };
  }, []);

  return layout;
}
