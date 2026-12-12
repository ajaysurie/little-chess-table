import { expect, test } from './fixtures';
import { isLegal, play } from './helpers/app';
import { START, U4 } from './positions';

const EXPECTED_S: Record<string, number> = { desktop: 102, 'ipad-landscape': 91, 'ipad-portrait': 93 };

test('E1 loads clean: 32 pieces, the greeting and the side picker', async ({ app, page }) => {
  await app.open();
  await expect(page.getByTestId('board')).toBeVisible();
  await expect(page.locator('[data-testid^="piece-"]')).toHaveCount(32);
  await expect(page.getByTestId('coach-line')).toContainText('Which pieces do you want?');
  await expect(page.getByTestId('side-w')).toBeVisible();
  await expect(page.getByTestId('side-b')).toBeVisible();
  expect(await app.audioLog()).toEqual([]);
  await app.shot('01-start');
  await app.chooseSide('w');
  await expect(page.getByTestId('tile-hint')).toContainText('What do I do now?');
});

test('E2 layout: square board inside the viewport, kid targets >= 60, no scrollbars, no overlap', async ({ app, page }) => {
  await app.open();
  await app.chooseSide('w');
  const vp = page.viewportSize();
  if (!vp) throw new Error('no viewport');
  const a1 = await app.square('a1').boundingBox();
  expect(a1).not.toBeNull();
  expect(Math.round(a1!.width)).toBe(EXPECTED_S[app.project]);
  expect(Math.abs(a1!.width - a1!.height)).toBeLessThan(1);
  const board = await page.getByTestId('board').boundingBox();
  expect(board).not.toBeNull();
  expect(Math.abs(board!.width - board!.height)).toBeLessThan(1.5);
  expect(board!.x).toBeGreaterThanOrEqual(0);
  expect(board!.y).toBeGreaterThanOrEqual(0);
  expect(board!.x + board!.width).toBeLessThanOrEqual(vp.width);
  expect(board!.y + board!.height).toBeLessThanOrEqual(vp.height);

  const scroll = await page.evaluate(() => ({
    w: document.documentElement.scrollWidth,
    h: document.documentElement.scrollHeight,
    iw: window.innerWidth,
    ih: window.innerHeight,
  }));
  expect(scroll.w).toBeLessThanOrEqual(scroll.iw);
  expect(scroll.h).toBeLessThanOrEqual(scroll.ih);

  const targets = await page.$$eval('[data-kid-target]', (els) =>
    els
      .filter((el) => !el.closest('[data-testid="board"]'))
      .map((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return { id: el.getAttribute('data-testid') ?? el.textContent?.trim() ?? '', x: r.x, y: r.y, w: r.width, h: r.height, hidden: s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0 || r.width === 0 };
      })
      .filter((t) => !t.hidden),
  );
  expect(targets.length).toBeGreaterThan(3);
  for (const t of targets) {
    expect(t.w, `${t.id} width`).toBeGreaterThanOrEqual(59.5);
    expect(t.h, `${t.id} height`).toBeGreaterThanOrEqual(59.5);
    const overlapsBoard = t.x < board!.x + board!.width && t.x + t.w > board!.x && t.y < board!.y + board!.height && t.y + t.h > board!.y;
    expect(overlapsBoard, `${t.id} overlaps the board`).toBe(false);
    expect(t.y + t.h, `${t.id} too close to the bottom edge`).toBeLessThanOrEqual(vp.height - 24 + 0.5);
    expect(t.x, `${t.id} too close to the left edge`).toBeGreaterThanOrEqual(16 - 0.5);
    expect(t.x + t.w, `${t.id} too close to the right edge`).toBeLessThanOrEqual(vp.width - 16 + 0.5);
  }
});

test('E3 + E6 + E23: tap move with legal dots and sounds; the real engine answers legally in time', async ({ app, page }) => {
  await app.open();
  expect(await app.audioLog()).toEqual([]);
  await app.chooseSide('w');
  await app.tapSquare('e2');
  await expect(page.getByTestId('legal-e3')).toBeVisible();
  await expect(page.getByTestId('legal-e4')).toBeVisible();
  await app.shot('02-piece-in-hand');
  await app.tapSquare('e4');
  await expect(app.piece('e4')).toHaveAttribute('data-piece', 'wp');
  // the clack plays when the gliding piece lands, a frame or two after the move
  await expect
    .poll(async () => {
      const log = await app.audioLog();
      return log.indexOf('pickup') >= 0 && log.lastIndexOf('clack') > log.indexOf('pickup');
    })
    .toBe(true);
  const reply = await app.waitOpponent(undefined, 5_000);
  expect(isLegal(play(START, 'e2e4'), reply.uci)).toBe(true);
  expect(reply.ms).toBeLessThan(5_000);
  const audio = await page.evaluate(() => (window as unknown as { __sct: { audioState(): string } }).__sct.audioState());
  expect(audio).toBe('running');
});

test('E4 drag move: the knight lands on f3', async ({ app }) => {
  await app.open();
  await app.chooseSide('w');
  await app.drag('g1', 'f3', { holdAtEnd: async () => void (await app.shot('03-mid-drag')) });
  await expect(app.piece('f3')).toHaveAttribute('data-piece', 'wn');
  await expect(app.piece('g1')).toHaveCount(0);
});

test('E5 illegal drop: the pawn goes home with the soft tok, no mark, no words', async ({ app, page }) => {
  await app.open();
  await app.chooseSide('w');
  await app.drag('e2', 'e5');
  await expect(app.piece('e2')).toHaveAttribute('data-piece', 'wp');
  await expect(app.piece('e5')).toHaveCount(0);
  await expect.poll(() => app.audioLog()).toContain('tok');
  expect(await app.marks()).toEqual([]);
  await expect(page.getByTestId('coach-line')).toBeHidden();
});

test('capture: Nxe4 takes the knight with a thud and fills the captured column', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U4);
  await app.tapMove('c3', 'e4');
  await expect(app.piece('e4')).toHaveAttribute('data-piece', 'wn');
  await expect.poll(() => app.audioLog()).toContain('thud');
  await expect(page.getByTestId('captured-player').locator('[data-piece="bn"]')).toHaveCount(1);
  await app.shot('04-capture');
  const reply = await app.waitOpponent(undefined, 6_000);
  expect(isLegal(play(U4, 'c3e4'), reply.uci)).toBe(true);
});

test('E21 saved game: two moves, reload, same position and mode', async ({ app, page }) => {
  await app.open();
  await app.chooseSide('w');
  await app.tapMove('e2', 'e4');
  const r1 = await app.waitOpponent(undefined);
  await app.tapMove('g1', 'f3');
  await app.waitOpponent(r1.uci);
  const before = await app.state();
  await page.waitForTimeout(1_300);
  await page.reload();
  await page.waitForFunction(() => Boolean((window as unknown as { __sct?: unknown }).__sct));
  await page.evaluate(() => (window as unknown as { __sct: { ready: Promise<void> } }).__sct.ready);
  const after = await app.state();
  expect(after.fen).toBe(before.fen);
  expect(after.mode).toBe(before.mode);
  expect(after.machine).toBe('playerTurn');
  await expect(page.locator('[data-testid^="piece-"]')).toHaveCount(32);
});

for (const level of [1, 2, 3, 4, 5, 6]) {
  test(`E27 level ${level}: the opponent answers 1.e4 with a legal move in under 4 s`, async ({ app }) => {
    await app.open({ level: String(level) });
    await app.call('setLevel', level);
    const fen = play(START, 'e2e4');
    await app.loadFen(fen, 'w');
    const reply = await app.waitOpponent(undefined, 6_000);
    expect(isLegal(fen, reply.uci)).toBe(true);
    expect(reply.ms).toBeLessThan(4_000);
    expect((await app.state()).level).toBe(level);
  });
}
