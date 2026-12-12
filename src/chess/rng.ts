// One seeded generator for every random choice (DESIGN.md 8.2): mulberry32.
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed from the clock in normal use. */
export function clockSeed(): number {
  return (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
}

/** Pick an index by weight. Returns -1 for an empty or all-zero list. */
export function pickWeighted(weights: readonly number[], rng: Rng): number {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (total <= 0) return -1;
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]);
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** true with probability p */
export function chance(p: number, rng: Rng): boolean {
  return rng() < p;
}

/** A shared, re-seedable generator for the app. */
let shared: Rng = mulberry32(clockSeed());
let sharedSeed = 0;
export function setSharedSeed(seed: number): void {
  sharedSeed = seed >>> 0;
  shared = mulberry32(sharedSeed);
}
export function sharedRng(): number {
  return shared();
}
export function currentSeed(): number {
  return sharedSeed;
}
