import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { App } from './helpers/app';
import { isLegal, play } from './helpers/app';
import { E13, GUARDED, U1, U4, U6 } from './positions';

const NEVER = /\b(blunder|mistake|wrong|bad|lose|lost|losing|hanging|careful|careless|silly|oops|engine|evaluation|tempo|material|inaccuracy)\b|should have|you forgot/i;

function withinKidLimits(line: string): void {
  const sentences = line.split(/(?<=[.?!])\s+/).filter((s) => s.trim().length > 0);
  const words = line.split(/\s+/).filter(Boolean);
  expect(sentences.length, line).toBeLessThanOrEqual(2);
  expect(words.length, line).toBeLessThanOrEqual(28);
  for (const s of sentences) expect(s.split(/\s+/).filter(Boolean).length, s).toBeLessThanOrEqual(16);
  expect(line).not.toMatch(NEVER);
  expect(line).not.toMatch(/\b[a-h][1-8]\b/);
}

function arrow(page: Page, from: string, to: string) {
  return page.locator(`[data-testid="mark-arrow"][data-from="${from}"][data-to="${to}"]`);
}

async function openTiles(app: App): Promise<void> {
  if (!(await app.page.getByTestId('tile-hint').isVisible())) await app.tap(app.page.getByTestId('ask-coach'));
  await expect(app.page.getByTestId('tile-hint')).toBeVisible();
}

async function hangTheKnight(app: App): Promise<void> {
  await app.open();
  await app.loadFen(U1);
  await app.drag('f3', 'g5');
  await app.waitMachine('nudgeOpen', 4_000);
}

test('E7 the look-closer nudge fires: wobble, a question, two buttons, no marks, the opponent waits', async ({ app, page }) => {
  await hangTheKnight(app);
  await expect(app.piece('g5')).toHaveClass(/wobble/);
  await expect(page.getByTestId('coach-line')).toContainText('knight');
  withinKidLimits((await page.getByTestId('coach-line').textContent()) ?? '');
  await expect(page.getByTestId('nudge-retry')).toBeVisible();
  await expect(page.getByTestId('nudge-anyway')).toBeVisible();
  await expect.poll(() => app.audioLog()).toContain('rock');
  await app.shot('05-nudge-asking');
  await page.waitForTimeout(2_000);
  const s = await app.state();
  expect(s.machine).toBe('nudgeOpen');
  expect(s.lastOpponentMove).toBeUndefined();
  expect(await app.marks()).toEqual([]);
});

test('E8 tapping Ollie shows why: attack arrow d8 to g5 and a danger ring', async ({ app, page }) => {
  await hangTheKnight(app);
  await app.tap(page.getByTestId('owl'));
  await expect(arrow(page, 'd8', 'g5')).toHaveCount(1);
  await expect(page.locator('[data-testid="mark-danger"][data-square="g5"]')).toHaveCount(1);
  await app.shot('06-nudge-showing');
});

test('E9 Try another square: the knight goes back, a safe move gets no prompt, the opponent moves', async ({ app, page }) => {
  await hangTheKnight(app);
  await app.tap(page.getByTestId('nudge-retry'));
  await expect(app.piece('f3')).toHaveAttribute('data-piece', 'wn');
  await app.waitMachine('playerTurn');
  await app.tapMove('f1', 'c4');
  const reply = await app.waitOpponent(undefined, 6_000);
  await expect(page.getByTestId('nudge-retry')).toBeHidden();
  expect(isLegal(play(U1, 'f1c4'), reply.uci)).toBe(true);
});

test('E10 Play it anyway: the opponent answers and Ollie says nothing more', async ({ app, page }) => {
  await hangTheKnight(app);
  await app.tap(page.getByTestId('nudge-anyway'));
  const reply = await app.waitOpponent(undefined, 6_000);
  expect(isLegal(play(U1, 'f3g5'), reply.uci)).toBe(true);
  await expect(page.getByTestId('coach-line')).toBeHidden();
});

test('E11 Grown-Up mode: the nudge is off by default', async ({ app, page }) => {
  await app.open({ mode: 'grownup' });
  await app.loadFen(U1);
  await app.drag('f3', 'g5');
  await app.waitOpponent(undefined, 6_000);
  await expect(page.getByTestId('nudge-retry')).toHaveCount(0);
});

test('E12 What do I do now?: always visible color-coded dock, 1-tap suggested move, arrow persists while picking up piece', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U6);
  await expect(page.getByTestId('tile-hint')).toBeVisible();
  await expect(page.getByTestId('tile-why')).toBeVisible();
  await expect(page.getByTestId('tile-safe')).toBeVisible();
  await expect(page.getByTestId('ask-voice')).toBeVisible();
  await app.shot('07-tiles-open');
  await app.tap(page.getByTestId('tile-hint'));
  await expect(page.getByTestId('coach-line')).toBeVisible();
  await expect(page.getByTestId('concept-chip')).toBeVisible();
  withinKidLimits((await page.getByTestId('coach-line').textContent()) ?? '');
  const primary = page.locator('[data-testid="mark-arrow"][data-kind="idea"]:not([data-faint="true"])');
  await expect(primary).toHaveCount(1);
  const from = (await primary.getAttribute('data-from')) ?? '';
  const to = (await primary.getAttribute('data-to')) ?? '';
  expect(isLegal(U6, from + to)).toBe(true);
  // Picking up the suggested piece keeps the idea arrow visible on screen
  await app.tapSquare(from);
  await expect(primary).toHaveCount(1);
  await app.shot('08-hint-step-3');
});

test('E13 Is my piece safe?: danger ring, attack arrow, and the words "in danger"', async ({ app, page }) => {
  await app.open();
  await app.loadFen(E13);
  await app.tapSquare('g5');
  await app.tap(page.getByTestId('tile-safe'));
  await expect(page.locator('[data-testid="mark-danger"][data-square="g5"]')).toHaveCount(1);
  await expect(arrow(page, 'd8', 'g5')).toHaveCount(1);
  await expect(page.getByTestId('coach-line')).toContainText('in danger');
  withinKidLimits((await page.getByTestId('coach-line').textContent()) ?? '');
  await app.shot('09-safety-answer');
});

test('safety answer with guard lines: an attacked but protected knight', async ({ app, page }) => {
  await app.open();
  await app.loadFen(GUARDED);
  await app.tapSquare('f3');
  await app.tap(page.getByTestId('tile-safe'));
  await expect(arrow(page, 'g4', 'f3')).toHaveCount(1);
  await expect(page.locator('[data-testid="mark-guard"]').first()).toBeVisible();
  await expect(page.getByTestId('coach-line')).toContainText('safe');
  await app.shot('10-safety-guarded');
});

test('E14 Free piece spotted right away via What do I do now?', async ({ app, page }) => {
  await app.open();
  await app.loadFen(U4);
  await app.tap(page.getByTestId('tile-hint'));
  await expect(page.getByTestId('coach-line')).toBeVisible();
  await expect(page.locator('[data-testid="mark-target"][data-square="e4"]')).toHaveCount(1);
  await expect(arrow(page, 'c3', 'e4')).toHaveCount(1);
});

test('E15 voice toggle (off by default, turning on speaks answers)', async ({ app, page }) => {
  await app.open();
  await app.loadFen(E13);
  await expect(page.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'false');
  await app.tap(page.getByTestId('voice-toggle'));
  await expect(page.getByTestId('voice-toggle')).toHaveAttribute('aria-pressed', 'true');
  const before = (await app.spoken()).length;
  await app.call('hear', 'is my night safe');
  await expect(page.locator('[data-testid="mark-danger"][data-square="g5"]')).toHaveCount(1);
  await expect(arrow(page, 'd8', 'g5')).toHaveCount(1);
  await expect.poll(async () => (await app.spoken()).length).toBe(before + 1);
});

test('E16 voice Ask Ollie button is ready with no text box and no overlap on short Safari iPad viewports', async ({ app, page }) => {
  await app.open({ voice: 'none' });
  await app.loadFen(U4);
  await expect(page.getByTestId('tile-hint')).toBeVisible();
  await expect(page.getByTestId('ask-voice')).toBeVisible();
  await expect(page.getByTestId('ask-text')).toHaveCount(0);

  // Verify the exact short Safari iPad viewport (URL bar + tab bar open: 1024x620) has ZERO overlap or clipping
  if (app.project === 'ipad-landscape') {
    await page.setViewportSize({ width: 1024, height: 620 });
    await app.loadFen(U6);
    await app.tap(page.getByTestId('tile-hint'));
    await expect(page.getByTestId('follow-up')).toBeVisible();
    await expect(page.getByTestId('watch-why')).toBeVisible();
    await app.shot('08b-ipad-safari-short');
    const card = (await page.getByTestId('coach-card').boundingBox())!;
    const follow = (await page.getByTestId('follow-up').boundingBox())!;
    const watch = (await page.getByTestId('watch-why').boundingBox())!;
    const dock = (await page.getByTestId('coaching-dock').boundingBox())!;
    const shelf = (await page.getByTestId('shelf-practice').boundingBox())!;
    expect(follow.y + follow.height).toBeLessThanOrEqual(card.y + card.height + 1);
    expect(watch.y + watch.height).toBeLessThanOrEqual(card.y + card.height + 1);
    expect(dock.y + dock.height).toBeLessThanOrEqual(shelf.y - 4);

    // Tapping Watch plays the animated ghost sequence and leaves the real board untouched
    await app.tap(page.getByTestId('watch-why'));
    await expect(page.getByTestId('demo')).toBeVisible();
    await app.tap(page.getByTestId('demo'));
    await expect(page.getByTestId('demo')).toBeHidden();
    expect((await app.state()).fen).toBe(U6);
  }
});

test('E16c guided opening lesson: Italian Game walks through moves with book replies and Watch', async ({ app, page }) => {
  await app.open({ voice: 'none' });
  await app.tap(page.getByTestId('open-lessons'));
  await expect(page.getByTestId('opening-picker')).toBeVisible();
  await app.tap(page.getByTestId('lesson-italian'));
  await expect(page.getByTestId('concept-chip')).toContainText('Italian Game · 1/5');
  await expect(page.getByTestId('watch-why')).toBeVisible();
  await expect(arrow(page, 'e2', 'e4')).toHaveCount(1);
  await app.tapMove('e2', 'e4');
  const reply = await app.waitOpponent(undefined, 5_000);
  expect(reply.uci).toBe('e7e5');
  await expect(page.getByTestId('concept-chip')).toContainText('Italian Game · 2/5');
  await expect(arrow(page, 'g1', 'f3')).toHaveCount(1);
});
