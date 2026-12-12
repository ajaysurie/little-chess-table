// Empty, exactly placed regions for the rail builder (DESIGN.md 2.1, 2.2). Each one is positioned
// from computeLayout; replace a placeholder with its component and keep the same rect.
import { rectStyle } from './computeLayout';
import type { Layout, Rect } from './computeLayout';

export type RegionName =
  | 'opponent-row'
  | 'quiet-zone'
  | 'coach-card'
  | 'ask'
  | 'shelf'
  | 'shelf-labels'
  | 'captured-opponent'
  | 'captured-player'
  | 'knob';

/** The rect of every rail region for this layout, by name. */
export function railRegions(layout: Layout): [RegionName, Rect][] {
  const r = layout.regions;
  const out: [RegionName, Rect][] = [
    ['opponent-row', r.opponentRow],
    ['quiet-zone', r.quietZone],
    ['coach-card', r.card],
    ['ask', r.ask],
    ['shelf', r.shelf],
    ['captured-opponent', r.capturedOpponent],
    ['captured-player', r.capturedPlayer],
    ['knob', r.knob],
  ];
  if (r.shelfLabels) out.push(['shelf-labels', r.shelfLabels]);
  return out;
}

export function RailPlaceholders({ layout }: { layout: Layout }) {
  return (
    <>
      {railRegions(layout).map(([name, rect]) => (
        <section key={name} className="region" data-region={name} aria-hidden="true" style={{ position: 'absolute', ...rectStyle(rect) }} />
      ))}
    </>
  );
}
