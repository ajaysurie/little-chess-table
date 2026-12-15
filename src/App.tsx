// The table. In development, ?harness=marks or ?harness=rail shows the builders' harnesses instead.
import { lazy, Suspense } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { TableApp } from './app/TableApp';

const DevHarness = import.meta.env.DEV ? lazy(() => import('./dev/DevApp')) : null;

export function App() {
  const harness = new URLSearchParams(window.location.search).get('harness');
  if (DevHarness && harness) {
    return (
      <Suspense fallback={null}>
        <DevHarness />
        <Analytics />
      </Suspense>
    );
  }
  return (
    <>
      <TableApp />
      <Analytics />
    </>
  );
}
