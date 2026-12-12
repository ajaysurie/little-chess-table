// The board wired to the harness store: play both sides by tap or drag, promote, take back, start
// a new game, watch captures, check, checkmate, marks, demos, the wobble and the sparkle.
import { useEffect } from 'react';
import { Board } from '../board/Board';
import type { Layout } from '../layout/computeLayout';
import { logSound, useHarness } from './harnessStore';
import { MARK_SAMPLES } from './samples';

export function BoardHarness({ layout, marksMode }: { layout: Layout; marksMode: boolean }) {
  const h = useHarness();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (marksMode) {
      // ?harness=marks&set=N picks one of the sample mark sets
      const index = Math.min(MARK_SAMPLES.length - 1, Math.max(0, Number(params.get('set') ?? 0) || 0));
      const sample = MARK_SAMPLES[index];
      useHarness.getState().loadFen(sample.fen, sample.marks);
      return;
    }
    const fen = params.get('fen');
    if (fen) useHarness.getState().loadFen(fen);
  }, [marksMode]);

  return (
    <Board
      fen={h.fen}
      orientation={h.orientation}
      S={layout.S}
      frame={layout.frame}
      x={layout.board.x}
      y={layout.board.y}
      interactive={!h.demo}
      selected={h.selected}
      legalTargets={h.legalTargets}
      onSelect={h.select}
      onMove={h.move}
      onSound={logSound}
      lastMove={h.lastMove}
      check={h.check}
      marks={h.marks}
      promotion={h.promotion}
      onPromote={h.promote}
      demo={h.demo}
      onDemoEnd={h.endDemo}
      wobble={h.wobble}
      tipped={h.tipped}
      sparkle={h.sparkle}
    />
  );
}
