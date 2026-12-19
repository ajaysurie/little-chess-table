import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { play } from './helpers/app';
import type { App } from './helpers/app';
import { START, U1 } from './positions';

async function friendGame(app: App, opts: { ollie?: boolean; side?: 'w' | 'b' } = {}): Promise<void> {
  await app.tap(app.page.getByTestId('play-friend'));
  if (opts.ollie) await app.tap(app.page.getByTestId('ollie-helps'));
  await app.chooseSide(opts.side);
}

async function moves(app: App, ...list: string[]): Promise<void> {
  for (const uci of list) {
    const { fen } = await app.state();
    await app.tapMove(uci.slice(0, 2), uci.slice(2, 4));
    await expect.poll(async () => (await app.state()).fen).toBe(play(fen, uci));
  }
}

/** Nothing in the card or the header is cut off or needs scrolling. */
async function nothingClipped(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const problems: string[] = [];
        const card = document.querySelector('.coach-card')!.getBoundingClientRect();
        for (const el of document.querySelectorAll('.opponent-name, .opponent-status, .coach-card-flow-body, .coach-card-portrait-top, .table-card-words'))
          if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) problems.push(`${el.className} clipped`);
        for (const el of document.querySelectorAll('.coach-card p, .coach-card button')) {
          const b = el.getBoundingClientRect();
          if (b.top < card.top || b.bottom > card.bottom + 1 || b.left < card.left || b.right > card.right) problems.push(`${el.className} outside the card`);
        }
        return problems;
      }),
    )
    .toEqual([]);
}

const SIZES = { desktop: [1280, 720], 'ipad-landscape': [1024, 620], 'ipad-portrait': [744, 1010] } as const;

test('F0 the start card fits for both opponents, with and without Ollie, on smaller screens too', async ({ app, page }) => {
  await app.open({ name: 'Christopher' });
  await page.evaluate(() => document.fonts.ready);
  const [width, height] = SIZES[app.project as keyof typeof SIZES];
  for (const size of ['full', 'small']) {
    if (size === 'small') await page.setViewportSize({ width, height });
    await app.tap(page.getByTestId('play-computer'));
    await app.shot(`36-${size}-computer`);
    await nothingClipped(page);
    await app.tap(page.getByTestId('play-friend'));
    await app.shot(`37-${size}-friend`);
    await nothingClipped(page);
    await app.tap(page.getByTestId('ollie-helps'));
    await app.shot(`38-${size}-friend-ollie`);
    await nothingClipped(page);
    await app.tap(page.getByTestId('ollie-helps'));
  }
  await app.chooseSide('w');
  await moves(app, 'e2e4');
  await app.shot('39-small-play');
  await nothingClipped(page);
});

test('F1 two people play to mate: no computer moves, no Ollie, and White or Black is named', async ({ app, page }) => {
  await app.open();
  await app.tap(page.getByTestId('play-friend'));
  await expect(page.getByTestId('coach-card')).toHaveCount(0);
  await app.shot('30-friend-setup');
  await app.chooseSide('w');
  await expect(page.locator('.opponent-name')).toHaveText("White's move");
  await moves(app, 'f2f3');
  await expect(page.locator('.opponent-name')).toHaveText("Black's move");
  await page.waitForTimeout(1_500);
  expect((await app.state()).fen).toBe(play(START, 'f2f3'));
  await expect(page.getByTestId('coaching-dock')).toHaveCount(0);
  await app.shot('31-friend-play');
  await moves(app, 'e7e5', 'g2g4', 'd8h4');
  await app.waitMachine('gameOver');
  await expect(page.getByTestId('table-card')).toContainText('Black wins');
  await app.shot('32-friend-mate');
  const ladder = await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    return JSON.parse(localStorage.getItem('lct.v1')!).profiles.kid.ladder;
  });
  expect(ladder).toEqual({ winsInRow: 0, lossesInRow: 0 });
  await app.tap(page.getByTestId('play-again'));
  await expect(page.getByTestId('play-friend')).toHaveAttribute('aria-checked', 'true');
});

test('F2 a side can only move its own pieces on its own turn, and Take back undoes one move', async ({ app, page }) => {
  await app.open();
  await friendGame(app);
  await app.tapMove('e7', 'e5');
  expect((await app.state()).fen).toBe(START);
  await moves(app, 'e2e4');
  await app.tapMove('d2', 'd4');
  expect((await app.state()).fen).toBe(play(START, 'e2e4'));
  await moves(app, 'e7e5');
  await app.tap(page.getByTestId('shelf-back'));
  expect((await app.state()).fen).toBe(play(START, 'e2e4'));
  expect((await app.state()).machine).toBe('friendTurn');
  await app.tap(page.getByTestId('shelf-back'));
  expect((await app.state()).fen).toBe(START);
});

test('F3 a friend game survives a reload on the friend’s turn', async ({ app, page }) => {
  await app.open();
  await friendGame(app);
  await moves(app, 'e2e4');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.reload();
  await page.waitForFunction(() => Boolean((window as unknown as { __sct?: unknown }).__sct));
  expect((await app.state()).machine).toBe('friendTurn');
  await moves(app, 'e7e5');
});

test('F4 with Ollie on he helps the picked side only', async ({ app, page }) => {
  await app.open();
  await friendGame(app, { ollie: true });
  await app.tap(page.getByTestId('tile-hint'));
  await expect(page.getByTestId('concept-chip')).toBeVisible();
  await moves(app, 'e2e4');
  await app.waitMachine('friendTurn');
  await expect(page.getByTestId('tile-hint')).toBeDisabled();
  await expect(page.getByTestId('ask-voice')).toBeDisabled();
  await app.shot('33-friend-ollie-waits');
  // the friend hangs a queen: no nudge, the move stands
  await moves(app, 'd7d5', 'g1f3');
  await app.waitMachine('friendTurn');
  await moves(app, 'd8d6', 'b1c3');
  await app.waitMachine('friendTurn');
  await moves(app, 'd6a3');
  expect((await app.state()).machine).toBe('playerTurn');
  await expect(page.getByTestId('tile-hint')).toBeEnabled();
});

test('F5 Ollie off against the computer: it still plays, and nothing coaches', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U1);
  await app.tap(page.getByTestId('knob'));
  await app.tap(page.getByTestId('set-ollie'));
  await app.tap(page.getByTestId('knob'));
  await expect(page.getByTestId('coaching-dock')).toHaveCount(0);
  await app.drag('f3', 'g5');
  await app.waitOpponent(undefined);
  await expect(page.getByTestId('coach-line')).toHaveCount(0);
  await app.call('hear', 'what should I do');
  await page.waitForTimeout(500);
  expect(await app.marks()).toEqual([]);
  await app.shot('34-computer-no-ollie');
});

test('F6 switching Ollie off during his nudge lets the move stand', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U1);
  await app.drag('f3', 'g5');
  await app.waitMachine('nudgeOpen');
  await app.tap(page.getByTestId('knob'));
  await app.tap(page.getByTestId('set-ollie'));
  await app.waitOpponent(undefined);
  await expect(page.getByTestId('nudge-retry')).toHaveCount(0);
});

test('F7 flip each turn: the board faces whoever moves next', async ({ app, page }) => {
  await app.open();
  await app.tap(page.getByTestId('knob'));
  await app.tap(page.getByTestId('set-flip-turn'));
  await app.tap(page.getByTestId('knob'));
  await friendGame(app);
  const board = page.getByTestId('board');
  await expect(board).toHaveAttribute('data-orientation', 'w');
  await moves(app, 'e2e4');
  await expect(board).toHaveAttribute('data-orientation', 'b');
  await moves(app, 'e7e5');
  await expect(board).toHaveAttribute('data-orientation', 'w');
});

test('F8 grown-up friend game keeps the move list', async ({ app, page }) => {
  await app.open({ mode: 'grownup' });
  await friendGame(app);
  await moves(app, 'e2e4', 'e7e5', 'g1f3');
  await app.shot('35-friend-grownup');
  await expect(page.getByTestId('table-card')).toContainText("White's knight moved");
});
