// Playwright's touchscreen can only tap (DESIGN.md 10.2). Drags and holds on the iPad projects dispatch
// pointerdown / pointermove / pointerup with pointerType 'touch' at real coordinates, so the app's pointer
// code runs exactly as it does under a finger.
import type { Page } from '@playwright/test';

interface Point {
  x: number;
  y: number;
}

async function dispatch(page: Page, type: string, p: Point, buttons: number): Promise<void> {
  await page.evaluate(
    ({ type: t, x, y, buttons: b }) => {
      const target = document.elementFromPoint(x, y) ?? document.body;
      target.dispatchEvent(
        new PointerEvent(t, {
          pointerId: 41,
          pointerType: 'touch',
          isPrimary: true,
          clientX: x,
          clientY: y,
          screenX: x,
          screenY: y,
          buttons: b,
          button: t === 'pointermove' ? -1 : 0,
          width: 20,
          height: 20,
          pressure: b ? 0.5 : 0,
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );
    },
    { type, x: p.x, y: p.y, buttons },
  );
}

export async function touchDrag(
  page: Page,
  from: Point,
  to: Point,
  opts: { steps?: number; beforeRelease?: (page: Page) => Promise<void> } = {},
): Promise<void> {
  const steps = opts.steps ?? 14;
  await dispatch(page, 'pointerdown', from, 1);
  for (let i = 1; i <= steps; i++) {
    const p = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
    await dispatch(page, 'pointermove', p, 1);
    await page.waitForTimeout(16);
  }
  if (opts.beforeRelease) await opts.beforeRelease(page);
  await dispatch(page, 'pointerup', to, 0);
}

export async function touchHold(page: Page, at: Point, ms: number): Promise<void> {
  await dispatch(page, 'pointerdown', at, 1);
  await page.waitForTimeout(ms);
  await dispatch(page, 'pointerup', at, 0);
}
