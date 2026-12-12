import type { PieceSymbol } from '../chess/types';

/** Every sound in DESIGN.md 5.3. There is no error sound. */
export type SoundName =
  | 'pickup'
  | 'clack'
  | 'thud'
  | 'tok'
  | 'tray'
  | 'rock'
  | 'knock'
  | 'nod'
  | 'chime'
  | 'listen-on'
  | 'listen-off'
  | 'win'
  | 'end'
  | 'tip'
  | 'press'
  | 'reset';

export interface PlayOptions {
  /** sets the strike pitch for clack, thud, tok, rock */
  piece?: PieceSymbol;
}
