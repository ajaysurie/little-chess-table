// A small dev tray of harness buttons. It sits in the quiet zone (landscape) or the card body
// (portrait) so it never covers the board. Hidden with ?panel=0.
import type { Square } from '../chess/types';
import type { Layout } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { useHarness } from './harnessStore';
import { CASTLING_DEMO, EN_PASSANT, EN_PASSANT_DEMO, ITALIAN, MARK_SAMPLES } from './samples';
import './harness.css';

let sampleIndex = 0;

export function DevPanel({ layout }: { layout: Layout }) {
  const h = useHarness();
  const r = layout.regions;
  // landscape: the quiet zone; portrait: the card body above the Ask button, which stays usable
  const area = layout.mode === 'landscape' ? r.quietZone : { x: r.cardLine.x - 8, y: r.card.y + 6, width: r.cardLine.width + 16, height: r.ask.y - 8 - (r.card.y + 6) };

  const nextMarks = () => {
    sampleIndex = (sampleIndex + 1) % MARK_SAMPLES.length;
    const s = MARK_SAMPLES[sampleIndex];
    h.loadFen(s.fen, s.marks);
  };

  const someSquare = (): Square => h.lastMove?.to ?? (h.orientation === 'w' ? 'e2' : 'e7');
  const kingToTip = (): Square | null => {
    const placement = h.fen.split(' ')[0];
    // the black king for the harness: find 'k' in the board field
    let rank = 8;
    for (const row of placement.split('/')) {
      let file = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) file += Number(ch);
        else {
          if (ch === 'k') return `${'abcdefgh'[file]}${rank}` as Square;
          file++;
        }
      }
      rank--;
    }
    return null;
  };

  return (
    <div className="dev-panel" style={rectStyle(area)} data-dev-panel="">
      <div className="dev-status">{h.status}</div>
      <div className="dev-buttons">
        <button type="button" onClick={h.takeBack}>Take back</button>
        <button type="button" onClick={h.newGame}>New game</button>
        <button type="button" onClick={h.flip}>Flip</button>
        <button type="button" onClick={nextMarks}>Marks</button>
        <button type="button" onClick={() => h.setMarks([])}>Clear</button>
        <button type="button" onClick={() => h.wobbleAt(someSquare())}>Wobble</button>
        <button type="button" onClick={() => h.tip(h.tipped ? null : kingToTip())}>Tip</button>
        <button type="button" onClick={() => h.sparkleAt([someSquare()])}>Sparkle</button>
        <button
          type="button"
          onClick={() => {
            h.loadFen(ITALIAN);
            setTimeout(() => useHarness.getState().startDemo(CASTLING_DEMO), 450);
          }}
        >
          Castle demo
        </button>
        <button
          type="button"
          onClick={() => {
            h.loadFen(EN_PASSANT);
            setTimeout(() => useHarness.getState().startDemo(EN_PASSANT_DEMO), 450);
          }}
        >
          En passant demo
        </button>
      </div>
    </div>
  );
}
