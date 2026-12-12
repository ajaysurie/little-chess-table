// Sounds asked for by the controls beside the board. The rail never plays audio itself: it names the
// sound (DESIGN.md 5.3, `press` for every wooden button) and the app's sound module plays it.
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { SoundName } from '../audio/types';

export type PlaySound = (name: SoundName) => void;

const silent: PlaySound = () => {};
const SoundContext = createContext<PlaySound>(silent);

export function UiSoundProvider({ play, children }: { play?: PlaySound; children: ReactNode }) {
  return <SoundContext.Provider value={play ?? silent}>{children}</SoundContext.Provider>;
}

export function useUiSound(): PlaySound {
  return useContext(SoundContext);
}
