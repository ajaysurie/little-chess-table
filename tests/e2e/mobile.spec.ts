import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MATE_IN_1, START, U1 } from './positions';

// Measure before tapping. Scrolling a clipped button into view would mask the regression.
async function checkControls(page: Page, scope = '.rail-root') {
  await expect.poll(() => page.evaluate((scope) => {
    const problems: string[] = [];
    const root = document.querySelector(scope)!;
    const board = document.querySelector('.board')!.getBoundingClientRect();
    const overlap = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    if (board.x < 0 || board.y < 0 || board.right > innerWidth || board.bottom > innerHeight) problems.push('board off screen');
    if (scope === '.rail-root' && overlap(board, document.querySelector('.coach-card')!.getBoundingClientRect())) problems.push('card over board');
    for (const el of document.querySelectorAll('html, body, .table, .corner-scroll, .tray-scroll, .coach-card, .coach-card-portrait-top, .opponent-name, .opponent-status')) {
      if (el.scrollWidth > el.clientWidth + 1) problems.push(el.className + ' too wide');
      if (!el.matches('.corner-scroll') && el.scrollHeight > el.clientHeight + 2) problems.push(el.className + ' too tall');
    }
    const controls = [...root.querySelectorAll('button, .opponent-name, .opponent-status, .tray-cell, .text-input')]
      .filter(el => el.getClientRects().length && (!el.closest('.corner-scroll') || el.closest('.corner-section:first-child')));
    for (const [i, el] of controls.entries()) {
      const id = el.getAttribute('data-testid') || el.className;
      const box = el.getBoundingClientRect();
      if (box.x < 0 || box.y < 0 || box.right > innerWidth || box.bottom > innerHeight) problems.push(id + ' off screen');
      if (scope === '.rail-root' && overlap(box, board)) problems.push(id + ' over board');
      if (el.matches('button:not(.concept-chip)') && Math.min(box.width, box.height) < 44) problems.push(id + ' small');
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) problems.push(id + ' clipped label');
      for (const other of controls.slice(0, i)) {
        if (overlap(box, other.getBoundingClientRect())) problems.push(id + ' over ' + other.className);
      }
      if (el.matches('button:enabled') && !el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) {
        problems.push(id + ' blocked');
      }
    }
    return problems;
  }, scope)).toEqual([]);
}

test('phone setup, lessons, opponent levels, notebook and settings', async ({ app, page }) => {
  await app.open();
  await page.evaluate(() => document.fonts.ready);
  const tap = (id: string) => page.getByTestId(id).tap();
  await expect(page.locator('.opponent-name')).toHaveText('Black');
  await checkControls(page);
  await tap('open-lessons');
  await expect(page.locator('.opening-pill')).toHaveCount(6);
  await checkControls(page);
  await page.locator('.opening-picker-back').tap();
  await tap('side-w');
  await tap('level-token');
  await tap('shelf-new');
  await expect(page.getByTestId('side-w')).toBeVisible();
  await tap('level-token');
  await expect(page.locator('.picker-cell')).toHaveCount(6);
  await checkControls(page);
  await tap('opponent-6');
  await expect(page.locator('.opponent-status')).toContainText('Level 6');
  await tap('shelf-secrets');
  await expect(page.getByTestId('tray-empty')).toHaveCount(6);
  await checkControls(page, '.tray');
  await tap('tray-close');
  await tap('knob');
  await expect(page.getByTestId('corner')).toBeVisible();
  await checkControls(page, '.corner');
  await page.getByTestId('set-voice').tap();
  await expect(page.getByTestId('set-voice')).toHaveAttribute('aria-checked', 'true');
  await tap('mode-grownup');
  await tap('corner-level-3');
  await tap('knob');
  await tap('side-w');
  await expect(page.locator('.dock-btn')).toHaveCount(4);
  await checkControls(page);
  await tap('tile-best');
  await expect(page.getByTestId('watch-why')).toBeVisible();
  await checkControls(page);
});

test('phone touch targets stay reachable during coaching, nudges and checkmate', async ({ app, page }) => {
  if (app.project === 'iphone') await page.setViewportSize({ width: 375, height: 667 });
  await app.open();
  await page.getByTestId('side-w').tap();
  await expect(page.locator('.dock-btn')).toHaveCount(3);
  await checkControls(page);
  await page.getByTestId('tile-hint').tap();
  await expect(page.getByTestId('follow-up')).toBeVisible();
  await checkControls(page);
  await app.loadFen(U1);
  await app.drag('f3', 'g5');
  await app.waitMachine('nudgeOpen');
  await checkControls(page);
  await page.getByTestId('nudge-retry').tap();
  await app.waitMachine('playerTurn');
  await app.loadFen(MATE_IN_1);
  await app.drag('a1', 'a8');
  await app.waitMachine('gameOver');
  await checkControls(page);
  await page.getByTestId('play-again').tap();
  await expect(page.getByTestId('side-b')).toBeVisible();
});

test('a viewport resize cancels a held piece and the next touch works', async ({ app, page }) => {
  await app.open();
  await app.chooseSide();
  const square = (await app.square('a1').boundingBox())!;
  await app.drag('g1', 'f3', {
    holdAtEnd: async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(async () => (await app.square('a1').boundingBox())!.width).not.toBe(square.width);
    },
  });
  expect((await app.state()).fen).toBe(START);
  await checkControls(page);
  await app.call('scriptOpponent', ['e7e5']);
  await app.tapMove('g1', 'f3');
  await expect(app.piece('f3')).toHaveAttribute('data-piece', 'wn');
  await app.waitOpponent(undefined);
  await expect(page.getByTestId('tile-why')).toBeEnabled();
  await page.getByTestId('shelf-new').tap();
  await expect(page.getByTestId('shelf-new')).toHaveText('Start over?');
  await checkControls(page);
});

test('phone friend game: start card, play, Ollie waiting and the result all fit', async ({ app, page }) => {
  if (app.project === 'iphone') await page.setViewportSize({ width: 375, height: 667 });
  await app.open();
  await page.evaluate(() => document.fonts.ready);
  const tap = (id: string) => page.getByTestId(id).tap();
  await app.shot('39-computer-setup');
  await tap('play-friend');
  await app.shot('40-friend-setup');
  await checkControls(page);
  await tap('ollie-helps');
  await app.shot('41-friend-setup-ollie');
  await checkControls(page);
  await tap('side-w');
  await app.tapMove('f2', 'f3');
  await app.waitMachine('friendTurn');
  await app.shot('42-friend-ollie-waits');
  await tap('knob');
  await tap('set-ollie');
  await tap('knob');
  await expect(page.getByTestId('table-card')).toBeVisible();
  await app.shot('43-friend-play');
  await checkControls(page);
  for (const [from, to] of [['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) await app.tapMove(from, to);
  await app.waitMachine('gameOver');
  await app.shot('44-friend-mate');
  await checkControls(page);
});
