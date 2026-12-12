// The builders' harness (development only): ?harness=marks shows every mark, ?harness=rail&scene=<name> a rail state.
import { useMemo } from 'react';
import { BoardHarness } from './BoardHarness';
import { DevPanel } from './DevPanel';
import { RailHarness, sceneFromUrl } from './RailHarness';
import { useLayout } from '../layout/useLayout';

export default function DevApp() {
  const layout = useLayout();
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const marksMode = params.get('harness') === 'marks';
  const railMode = params.get('harness') === 'rail';
  return (
    <main className="table" data-layout={layout.mode}>
      <BoardHarness layout={layout} marksMode={marksMode} />
      <RailHarness layout={layout} initialScene={railMode ? (sceneFromUrl(params) ?? 'rest') : null} showPicker={railMode} />
      {!railMode && <DevPanel layout={layout} />}
    </main>
  );
}
