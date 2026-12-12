import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// fonts are bundled: nothing loads from the network (DESIGN.md 3.2)
import '@fontsource-variable/fraunces/full.css';
import '@fontsource/andika/400.css';
import '@fontsource/andika/700.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/board.css';
import { App } from './App';
import { boot } from './app/boot';
import { initMotionPrefs } from './board/motion';

initMotionPrefs();
boot();

// touch rules (DESIGN.md 2.3): no context menu, no pinch zoom, no double-tap zoom
const block = (e: Event) => e.preventDefault();
document.addEventListener('contextmenu', block);
document.addEventListener('gesturestart', block);
document.addEventListener('gesturechange', block);
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
