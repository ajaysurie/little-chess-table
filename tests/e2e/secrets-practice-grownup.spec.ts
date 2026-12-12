import { expect, test } from './fixtures';
import { MATE_IN_1, U5, U6, U7 } from './positions';

test('E17 en passant: the badge, the demo leaves the game untouched, then the real capture is saved', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U5);
  const badge = page.getByTestId('badge');
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('En passant');
  await app.shot('11-secret-badge');
  await app.tap(badge);
  const demo = page.getByTestId('demo');
  await expect(demo).toBeVisible();
  await page.waitForTimeout(1_500);
  await app.shot('12-en-passant-demo');
  await expect(demo).toBeHidden({ timeout: 8_000 });
  expect((await app.state()).fen).toBe(U5);
  await app.tapMove('e5', 'd6');
  await expect(app.piece('d5')).toHaveCount(0);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const raw = localStorage.getItem('lct.v1');
          return raw ? Boolean(JSON.parse(raw).secrets?.enPassant) : false;
        }),
      { timeout: 5_000 },
    )
    .toBe(true);
});

test('E18 castling by drag puts the rook on f1 and finds a secret', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U6);
  await app.drag('e1', 'g1');
  await expect(app.piece('g1')).toHaveAttribute('data-piece', 'wk');
  await expect(app.piece('f1')).toHaveAttribute('data-piece', 'wr');
  await expect(page.getByTestId('badge')).toContainText('Castling');
  await expect.poll(() => app.audioLog()).toContain('chime');
  await app.shot('13-castling-secret');
});

test('E18 promotion: the picker shows four pieces and the knight is chosen', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U7);
  await app.tapMove('e7', 'e8');
  for (const p of ['q', 'n', 'r', 'b']) await expect(page.getByTestId(`promo-${p}`)).toBeVisible();
  await app.shot('14-promotion-picker');
  await app.tap(page.getByTestId('promo-n'));
  await expect(app.piece('e8')).toHaveAttribute('data-piece', 'wn');
});

test('E22 checkmate: the king tips, the win sound, Play again', async ({ app, page }) => {
  await app.open();
  await app.loadFen(MATE_IN_1);
  await app.drag('a1', 'a8');
  await app.waitMachine('gameOver', 6_000);
  await expect(app.piece('g8')).toHaveClass(/tipped/);
  await expect.poll(() => app.audioLog()).toContain('win');
  await expect(page.getByTestId('play-again')).toBeVisible();
  await expect(page.getByTestId('coach-line')).toContainText('Checkmate');
  await app.shot('15-checkmate');
});

test('E19 Protect Your Pieces: spot the piece in danger, a peg drops, the live game comes back', async ({ app, page }) => {
  await app.open();
  await app.chooseSide('w');
  await app.tapMove('e2', 'e4');
  await app.waitOpponent(undefined);
  const live = (await app.state()).fen;
  await app.tap(page.getByTestId('shelf-practice'));
  await app.waitMachine('practice');
  const current = await page.evaluate(() =>
    (window as unknown as { __sct: { practice: { current(): { fen: string; type: string; inDanger: string[] } | null } } }).__sct.practice.current(),
  );
  expect(current).not.toBeNull();
  expect(current!.inDanger).toHaveLength(1);
  await expect(page.getByTestId('peg')).toHaveCount(0);
  await app.tapSquare(current!.inDanger[0]);
  await expect(page.getByTestId('peg')).toHaveCount(1);
  await app.shot('16-practice');
  await app.tap(page.getByTestId('shelf-practice'));
  await app.waitMachine('playerTurn');
  expect((await app.state()).fen).toBe(live);
});

test('E20 Grown-Up mode: quick mode toggle, 1-tap settings, level 6 max, whisper bar, Italian Game, move list', async ({ app, page }) => {
  await app.open();
  // Quick mode pill toggles cleanly right from the header
  const modePill = page.getByTestId('mode-toggle');
  await expect(modePill).toContainText('Kid');
  await app.tap(modePill);
  expect((await app.state()).mode).toBe('grownup');
  await expect(modePill).toContainText('Grown-up');
  await app.tap(modePill);
  expect((await app.state()).mode).toBe('kid');

  // 1-tap Settings button opens Settings immediately (no 2s hold)
  const knob = page.getByTestId('knob');
  await app.tap(knob);
  await expect(page.getByTestId('corner')).toBeVisible();
  await app.shot('17-grownup-corner');
  await app.tap(page.getByTestId('mode-grownup'));
  await app.tap(page.getByTestId('corner-level-6'));
  expect((await app.state()).level).toBe(6);
  await app.tap(page.getByTestId('corner-level-3'));
  await app.tap(page.getByTestId('set-whisper'));
  await expect(page.getByTestId('set-whisper')).toHaveAttribute('aria-checked', 'true');
  await app.tap(knob);
  await expect(page.getByTestId('corner')).toBeHidden();
  expect((await app.state()).mode).toBe('grownup');
  await app.chooseSide('w');
  await app.call('scriptOpponent', ['e7e5', 'b8c6']);
  await app.tapMove('e2', 'e4');
  const r1 = await app.waitOpponent(undefined);
  expect(r1.uci).toBe('e7e5');
  await app.tapMove('g1', 'f3');
  const r2 = await app.waitOpponent(r1.uci);
  expect(r2.uci).toBe('b8c6');
  await app.tapMove('f1', 'c4');
  await expect(page.getByTestId('opening-name')).toContainText('Italian Game');
  await expect(page.getByTestId('whisper-bar')).toBeVisible();
  await expect(page.getByTestId('move-list')).toBeVisible();
  await app.waitOpponent(r2.uci, 8_000);
  await app.shot('18-grownup');
});
