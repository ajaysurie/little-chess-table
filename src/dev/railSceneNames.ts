// The rail harness's scenes (?harness=rail&scene=<name>). No imports, so scripts can read it too.
export const SCENES = [
  'rest',
  'tiles',
  'tiles-mic',
  'speaking',
  'follow-up',
  'badge',
  'nudge',
  'nudge-show',
  'tray',
  'corner',
  'practice',
  'practice-end',
  'picker',
  'ladder',
  'face-down',
  'listening',
  'thinking',
  'side-pick',
  'game-over',
  'grownup',
  'grownup-tiles',
] as const;

export type SceneName = (typeof SCENES)[number];
