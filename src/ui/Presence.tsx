// Shows `value` while it is set and keeps the last one on screen while its exit animation plays.
import type { ReactNode } from 'react';
import { useLastValue, usePresence } from './hooks';

export function Presence<T>({ value, exitMs = 160, children }: { value: T | null | undefined; exitMs?: number; children(value: T, exiting: boolean): ReactNode }) {
  const p = usePresence(value !== null && value !== undefined, exitMs);
  const last = useLastValue(value);
  const shown = value ?? last;
  if (!p.mounted || shown === null || shown === undefined) return null;
  return <>{children(shown, p.exiting)}</>;
}
