// The artwork files (DESIGN.md 3.8): WebP first, the PNG if the WebP fails, and a drawn fallback when
// both fail (the word "Ollie" for the owl, a brass disc for the medallion). Each set of files is loaded
// once for the whole app and shared by every component that shows it.
import { useEffect, useState } from 'react';

export const OWL_SOURCES: readonly string[] = ['/assets/coach-owl.webp', '/assets/coach-owl.png'];
export const MEDALLION_SOURCES: readonly string[] = ['/assets/discovery-medallion.webp', '/assets/discovery-medallion.png'];
/** a small copy of the table texture, multiplied into wooden controls for real grain */
export const GRAIN_URL = '/assets/table-wood-512.webp';

/** Owl photo geometry (3.8): the owl spans x 343 to 689, y 263 to 809; the window is 640 tall from y 212, centred on x 516. */
export const OWL_PHOTO = {
  size: 1024,
  windowTop: 212,
  windowHeight: 640,
  centreX: 516,
  owlLeft: 343,
  owlRight: 689,
  owlTop: 263,
  baseY: 809,
  /** the level 5 token: a 250 px square from (387, 300) */
  face: { x: 387, y: 300, size: 250 },
} as const;

/** Medallion geometry (3.8): seen through a circle of radius 224 around (512, 513). */
export const MEDALLION_CROP = { offsetX: 288, offsetY: 289, window: 448 } as const;

export interface ArtworkStatus {
  /** the file to show, or null when every file failed */
  src: string | null;
  failed: boolean;
}

const known = new Map<string, ArtworkStatus>();
const loading = new Map<string, Promise<ArtworkStatus>>();

function loads(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

function resolveArtwork(sources: readonly string[]): Promise<ArtworkStatus> {
  const key = sources.join('|');
  let pending = loading.get(key);
  if (!pending) {
    pending = (async () => {
      for (const src of sources) if (await loads(src)) return { src, failed: false };
      return { src: null, failed: true };
    })().then((status) => {
      known.set(key, status);
      return status;
    });
    loading.set(key, pending);
  }
  return pending;
}

/** The first file of `sources` that loads. Until that is known the first file is assumed. */
export function useArtwork(sources: readonly string[]): ArtworkStatus {
  const key = sources.join('|');
  const [status, setStatus] = useState<ArtworkStatus>(() => known.get(key) ?? { src: sources[0] ?? null, failed: false });
  useEffect(() => {
    let live = true;
    const done = known.get(key);
    if (done) setStatus(done);
    else
      void resolveArtwork(key.split('|')).then((s) => {
        if (live) setStatus(s);
      });
    return () => {
      live = false;
    };
  }, [key]);
  return status;
}

/** Background style that shows the medallion's round face at diameter `d` (3.8). */
export function medallionBackground(src: string, d: number): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } {
  const k = d / MEDALLION_CROP.window;
  return {
    backgroundImage: `url("${src}")`,
    backgroundSize: `${1024 * k}px ${1024 * k}px`,
    backgroundPosition: `${-MEDALLION_CROP.offsetX * k}px ${-MEDALLION_CROP.offsetY * k}px`,
  };
}

/** Background style that shows the owl's face (the level 5 token) at diameter `d` (3.8). */
export function owlFaceBackground(src: string, d: number): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } {
  const k = d / OWL_PHOTO.face.size;
  return {
    backgroundImage: `url("${src}")`,
    backgroundSize: `${1024 * k}px ${1024 * k}px`,
    backgroundPosition: `${-OWL_PHOTO.face.x * k}px ${-OWL_PHOTO.face.y * k}px`,
  };
}
