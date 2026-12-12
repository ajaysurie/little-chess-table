// A coach prompt's buttons (DESIGN.md 3.5, 8.1, 8.4, 4.4): one main button (sage, 76 tall, cream
// label) and an optional second one (maple, 64 tall, ink label). The look-closer nudge uses "Try
// another square" and "Play it anyway"; practice ends with "Back to my game" and "Five more"; a
// finished game shows "Play again" alone. In landscape they stack where the Ask button and the shelf
// were; in portrait they sit side by side where the Ask button was.
import type { CSSProperties } from 'react';
import { Sparkle } from '../board/Effects';
import type { Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { Pressable } from '../ui/Pressable';

export interface PromptAction {
  label: string;
  onPress(): void;
  testId?: string;
}

/** A coach prompt in the Ask button's place. */
export interface PromptModel {
  main: PromptAction;
  /** with a second button the prompt takes the shelf's space in landscape and quiets it in portrait */
  second?: PromptAction | null;
  /** after a win: a brass glint around the main button */
  celebrate?: boolean;
}

/** The look-closer nudge (8.1): "Try another square" (sage) and "Play it anyway" (maple). */
export function nudgePrompt(onRetry: () => void, onAnyway: () => void): PromptModel {
  return {
    main: { label: 'Try another square', testId: 'nudge-retry', onPress: onRetry },
    second: { label: 'Play it anyway', testId: 'nudge-anyway', onPress: onAnyway },
  };
}

/** The end of a practice set (8.4): "Back to my game" and "Five more". */
export function practiceEndPrompt(onBack: () => void, onMore: () => void): PromptModel {
  return {
    main: { label: 'Back to my game', testId: 'practice-back', onPress: onBack },
    second: { label: 'Five more', testId: 'practice-more', onPress: onMore },
  };
}

/** After any ending: "Play again" plus an optional "Best move" replay button. */
export function playAgainPrompt(onPress: () => void, celebrate = false, onBestMove?: () => void): PromptModel {
  return {
    main: { label: 'Play again', testId: 'play-again', onPress },
    ...(onBestMove ? { second: { label: 'Best move', testId: 'best-move-replay', onPress: onBestMove } } : {}),
    celebrate,
  };
}

export interface PromptButtonsProps {
  rect?: Rect;
  arrangement: 'stack' | 'row';
  main: PromptAction;
  second?: PromptAction | null;
  /** a gentle brass glint around the main button once (after a win) */
  celebrate?: boolean;
  /** renders inside a flex column/row instead of absolute positioning */
  inFlow?: boolean;
  exiting?: boolean;
}

const MAIN_H = 76;
const SECOND_H = 64;
const STACK_GAP = 14;
const ROW_GAP = 14;

export function PromptButtons({ rect, arrangement, main, second, celebrate, inFlow, exiting }: PromptButtonsProps) {
  if (inFlow) {
    return (
      <div className={`prompt prompt-flow ${arrangement}${exiting ? ' exiting' : ''}`}>
        <Pressable className="wood-pill sage prompt-main" kid testId={main.testId} onPress={main.onPress}>
          <span className="pill-grain" aria-hidden="true" />
          <span className="pill-label">{main.label}</span>
        </Pressable>
        {second && (
          <Pressable className="wood-pill maple prompt-second" kid testId={second.testId} onPress={second.onPress}>
            <span className="pill-grain" aria-hidden="true" />
            <span className="pill-label">{second.label}</span>
          </Pressable>
        )}
      </div>
    );
  }
  const box = rect ?? { x: 0, y: 0, width: 268, height: 154 };
  const row = arrangement === 'row';
  const mainH = row ? Math.min(MAIN_H, box.height) : MAIN_H;
  const secondH = row ? Math.min(SECOND_H, box.height) : SECOND_H;
  const mainW = row && second ? Math.round((box.width - ROW_GAP) * 0.54) : box.width;
  const secondW = row ? box.width - mainW - ROW_GAP : box.width;
  const mainStyle: CSSProperties = row
    ? { left: 0, top: (box.height - mainH) / 2, width: mainW, height: mainH }
    : { left: 0, top: 0, width: mainW, height: mainH };
  const secondStyle: CSSProperties = row
    ? { left: mainW + ROW_GAP, top: (box.height - secondH) / 2, width: secondW, height: secondH, animationDelay: '40ms' }
    : { left: 0, top: MAIN_H + STACK_GAP, width: secondW, height: secondH, animationDelay: '40ms' };
  return (
    <div className={`prompt ${arrangement}${exiting ? ' exiting' : ''}`} style={rectStyle(box)}>
      <Pressable className="wood-pill sage prompt-main" kid testId={main.testId} style={mainStyle} onPress={main.onPress}>
        <span className="pill-grain" aria-hidden="true" />
        <span className="pill-label">{main.label}</span>
      </Pressable>
      {celebrate && (
        <Sparkle rect={{ x: -8, y: -8 + (mainStyle.top as number), width: mainW + 16, height: mainH + 16 }} seed={11} count={8} />
      )}
      {second && (
        <Pressable className="wood-pill maple prompt-second" kid testId={second.testId} style={secondStyle} onPress={second.onPress}>
          <span className="pill-grain" aria-hidden="true" />
          <span className="pill-label">{second.label}</span>
        </Pressable>
      )}
    </div>
  );
}
