// Dev screenshots of the board harness in a real browser (chromium, device scale 2), at the three
// sizes of DESIGN.md 10.2 plus the smallest (S 78) and largest (S 120) squares. Plays taps and real
// pointer drags (mouse on desktop, touch on the iPads): moves, a capture with its dust, castling,
// en passant, an illegal drop, the promotion picker (cancelled, then chosen), the marks harness, the
// wobble, check, the checkmate tip, a ghost demo, a new game, the sparkle, a turned board, and a
// reduced-motion pass. Checks the layout's square size, the pieces, and the sounds the board asked for.
// Fails on any console error or warning, page error, failed request or request to another origin.
//
//   npx vite --port 5199 --strictPort &
//   npx tsx scripts/dev-shots.ts [--url=http://localhost:5199] [--only=<device name>|reduced]
import { chromium } from '@playwright/test';
import type { Browser, BrowserContext, CDPSession, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// brings in the dev-only window.__harness type
import type {} from '../src/dev/harnessStore';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'screenshots', 'dev');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const base = arg('url') ?? 'http://localhost:5199';
const only = arg('only');

interface Device {
  name: string;
  width: number;
  height: number;
  touch: boolean;
  /** the square size the layout table promises (DESIGN.md 2.2) */
  S: number;
  /** only the start position: a check of the pieces at this square size */
  startOnly?: boolean;
}

const DEVICES: Device[] = [
  { name: 'desktop', width: 1440, height: 900, touch: false, S: 102 },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true, S: 91 },
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true, S: 93 },
  // the smallest and largest squares: every piece must still read as a carved Staunton piece
  { name: 'ipad-10-S78', width: 1080, height: 810, touch: true, S: 78, startOnly: true },
  { name: 'large-S120', width: 1920, height: 1200, touch: false, S: 120, startOnly: true },
];

const problems: string[] = [];
/** sounds the board asked for, from the harness's dev log */
let sounds: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function watch(page: Page, device: Device): void {
  const origin = new URL(base).origin;
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`${device.name} console.${msg.type()}: ${msg.text()}`);
    const sound = /^\[sound\] (\S+)/.exec(msg.text());
    if (sound) sounds.push(sound[1]);
  });
  page.on('pageerror', (err) => problems.push(`${device.name} page error: ${err.message}`));
  page.on('requestfailed', (req) => problems.push(`${device.name} request failed: ${req.url()} ${req.failure()?.errorText ?? ''}`));
  page.on('response', (res) => {
    if (res.status() >= 400) problems.push(`${device.name} HTTP ${res.status()}: ${res.url()}`);
  });
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) problems.push(`${device.name} request to another origin: ${url}`);
  });
}

async function centre(page: Page, square: string): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId(`sq-${square}`).boundingBox();
  if (!box) throw new Error(`no square ${square}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`${base}/?${query}`);
  await page.getByTestId('board').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await sleep(500);
}

async function tap(page: Page, device: Device, square: string): Promise<void> {
  const c = await centre(page, square);
  if (device.touch) await page.touchscreen.tap(c.x, c.y);
  else await page.mouse.click(c.x, c.y);
}

/** a real drag: touch through CDP touch events (pointerType touch), or the mouse */
async function drag(page: Page, cdp: CDPSession, device: Device, from: string, to: string, opts: { holdAt?: number; shot?: string } = {}): Promise<void> {
  const a = await centre(page, from);
  const b = await centre(page, to);
  const steps = 14;
  const point = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  if (device.touch) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y, id: 1 }] });
    for (let i = 1; i <= steps; i++) {
      const p = point(i / steps);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await sleep(16);
      if (opts.holdAt && Math.abs(i / steps - opts.holdAt) < 0.5 / steps && opts.shot) {
        await sleep(260);
        await shot(page, opts.shot);
      }
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      const p = point(i / steps);
      await page.mouse.move(p.x, p.y);
      await sleep(16);
      if (opts.holdAt && Math.abs(i / steps - opts.holdAt) < 0.5 / steps && opts.shot) {
        await sleep(260);
        await shot(page, opts.shot);
      }
    }
    await page.mouse.up();
  }
}

let current = '';
async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(outDir, `${current}-${name}.png`) });
}

/** call one action of the dev harness store */
async function harness(page: Page, action: string, ...args: unknown[]): Promise<void> {
  await page.evaluate(
    ([name, rest]) => {
      const state = window.__harness!.getState() as unknown as Record<string, (...a: unknown[]) => void>;
      state[name as string](...(rest as unknown[]));
    },
    [action, args] as const,
  );
}

async function pieceOn(page: Page, square: string): Promise<string | null> {
  const el = page.getByTestId(`piece-${square}`);
  return (await el.count()) ? el.getAttribute('data-piece') : null;
}

function expectPiece(actual: string | null, want: string, where: string): void {
  if (actual !== want) problems.push(`${current}: expected ${want} on ${where}, found ${actual ?? 'nothing'}`);
}

async function run(device: Device, context: BrowserContext): Promise<void> {
  current = device.name;
  sounds = [];
  const page = await context.newPage();
  watch(page, device);
  const cdp = await context.newCDPSession(page);

  // 1. the start position
  await open(page, 'panel=0');
  await shot(page, '01-start');
  const pieces = await page.locator('[data-testid^="piece-"]').count();
  if (pieces !== 32) problems.push(`${device.name}: ${pieces} pieces at the start`);
  const a1 = await page.getByTestId('sq-a1').boundingBox();
  if (!a1 || Math.round(a1.width) !== device.S) problems.push(`${device.name}: square is ${a1?.width}px, the layout says ${device.S}`);
  const board = await page.getByTestId('board').boundingBox();
  if (!board || board.x < 0 || board.y < 0 || board.x + board.width > device.width || board.y + board.height > device.height) {
    problems.push(`${device.name}: the board is not fully inside the viewport`);
  }
  const scroll = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  if (scroll[0] > device.width || scroll[1] > device.height) problems.push(`${device.name}: the page scrolls`);
  if (device.startOnly) {
    await page.close();
    return;
  }

  // 2. a piece in hand with its legal dots, then a tap move
  await tap(page, device, 'e2');
  await sleep(350);
  await shot(page, '02-selected');
  await tap(page, device, 'e4');
  await sleep(600);
  expectPiece(await pieceOn(page, 'e4'), 'wp', 'e4');
  await tap(page, device, 'e7');
  await tap(page, device, 'e5');
  await sleep(600);

  // 3. a real drag, with a picture mid-drag
  await drag(page, cdp, device, 'g1', 'f3', { holdAt: 0.6, shot: '03-mid-drag' });
  await sleep(600);
  expectPiece(await pieceOn(page, 'f3'), 'wn', 'f3');
  // the target under the finger shows the soft disc and a bigger dot
  await drag(page, cdp, device, 'b8', 'c6', { holdAt: 1, shot: '03b-drag-target' });
  await sleep(500);
  await tap(page, device, 'f1');
  await tap(page, device, 'b5');
  await sleep(500);
  await drag(page, cdp, device, 'a7', 'a6');
  await sleep(500);

  // 4. a capture, with the ripple and the wood dust
  await tap(page, device, 'b5');
  await tap(page, device, 'c6');
  await sleep(330);
  await shot(page, '04-capture-dust');
  await sleep(700);
  expectPiece(await pieceOn(page, 'c6'), 'wb', 'c6');
  // the recapture by drag: dropped on the bishop
  await drag(page, cdp, device, 'd7', 'c6');
  await sleep(800);
  expectPiece(await pieceOn(page, 'c6'), 'bp', 'c6 after the recapture');
  await shot(page, '05-after-capture');

  // 5. an illegal drop goes home with the tok
  await drag(page, cdp, device, 'e1', 'e3');
  await sleep(700);
  expectPiece(await pieceOn(page, 'e1'), 'wk', 'e1');
  for (const want of ['pickup', 'clack', 'thud', 'tok']) {
    if (!sounds.includes(want)) problems.push(`${device.name}: no ${want} sound (heard ${sounds.join(', ')})`);
  }

  // castling by drag moves the rook too; en passant by tap takes the passed pawn
  await open(page, 'panel=0&fen=r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R%20w%20KQkq%20-%204%204');
  await drag(page, cdp, device, 'e1', 'g1');
  await sleep(700);
  expectPiece(await pieceOn(page, 'g1'), 'wk', 'g1 after castling');
  expectPiece(await pieceOn(page, 'f1'), 'wr', 'f1 after castling');
  await open(page, 'panel=0&fen=rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR%20w%20KQkq%20d6%200%203');
  await tap(page, device, 'e5');
  await tap(page, device, 'd6');
  await sleep(700);
  expectPiece(await pieceOn(page, 'd6'), 'wp', 'd6 after en passant');
  if ((await page.getByTestId('piece-d5').count()) !== 0) problems.push(`${device.name}: the passed pawn is still on d5`);

  // 6. the wobble, caught mid-swing
  await open(page, 'panel=0&fen=r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R%20b%20KQkq%20-%203%203');
  await harness(page, 'wobbleAt', 'g5');
  await sleep(105);
  await shot(page, '06-wobble');
  const wobbling = await page.getByTestId('piece-g5').getAttribute('class');
  if (!wobbling?.includes('wobble')) problems.push(`${device.name}: the g5 piece has no wobble class`);

  // 7. the promotion picker, by drag
  await open(page, 'panel=0&fen=8/4P1k1/8/8/8/8/6K1/8%20w%20-%20-%200%201');
  await drag(page, cdp, device, 'e7', 'e8');
  await sleep(500);
  await shot(page, '07-promotion');
  // a tap elsewhere puts the pawn back
  sounds = [];
  await tap(page, device, 'a3');
  await sleep(600);
  expectPiece(await pieceOn(page, 'e7'), 'wp', 'e7 after a tap elsewhere');
  if (!sounds.includes('tok')) problems.push(`${device.name}: the pawn went back without the tok`);
  await tap(page, device, 'e7');
  await tap(page, device, 'e8');
  await sleep(500);
  await page.getByTestId('promo-n').click({ force: true });
  await sleep(700);
  expectPiece(await pieceOn(page, 'e8'), 'wn', 'e8');
  await shot(page, '08-promoted');

  // 8. checkmate: the king tips over
  await open(page, 'panel=0&fen=6k1/5ppp/8/8/8/8/8/R5K1%20w%20-%20-%200%201');
  await tap(page, device, 'a1');
  await tap(page, device, 'a8');
  await sleep(2200);
  const tipped = await page.locator('.piece.tipped').count();
  if (tipped !== 1) problems.push(`${device.name}: no tipped king after mate`);
  await shot(page, '09-checkmate');

  // 9. check glow (a check, not a mate: the bishop on b5 checks the king on e8)
  await open(page, 'panel=0&fen=rnbqkbnr/ppp2ppp/8/1B1pp3/4P3/8/PPPP1PPP/RNBQK1NR%20b%20KQkq%20-%201%203');
  await shot(page, '10-check');
  if ((await page.locator('.check-glow[data-square="e8"]').count()) !== 1) problems.push(`${device.name}: no check glow under the king`);

  // 10. the marks harness, all three sets
  for (const set of [0, 1, 2]) {
    await open(page, `harness=marks&panel=0&set=${set}`);
    await sleep(1100);
    await shot(page, `11-marks-${set}`);
  }

  // 11. a demo, half way, then a new game gliding home
  await open(page, 'panel=0&fen=r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R%20w%20KQkq%20-%204%204');
  await page.evaluate(() => {
    const h = window.__harness!.getState();
    h.startDemo({
      durationMs: 3800,
      steps: [
        { atMs: 0, dim: true, hide: ['e1', 'h1'], marks: [{ type: 'ghost', square: 'e1', piece: 'wk' }, { type: 'ghost', square: 'h1', piece: 'wr' }] },
        { atMs: 700, dim: true, hide: ['e1', 'h1'], marks: [{ type: 'ghost', square: 'g1', piece: 'wk' }, { type: 'ghost', square: 'h1', piece: 'wr' }, { type: 'step', square: 'g1', n: 1 }] },
        {
          atMs: 1800,
          dim: true,
          hide: ['e1', 'h1'],
          marks: [{ type: 'ghost', square: 'g1', piece: 'wk' }, { type: 'ghost', square: 'f1', piece: 'wr', from: 'h1' }, { type: 'step', square: 'g1', n: 1 }, { type: 'step', square: 'f1', n: 2 }],
        },
      ],
    });
  });
  await sleep(2050);
  await shot(page, '12-demo');
  if ((await page.getByTestId('demo').count()) !== 1) problems.push(`${device.name}: no demo layer`);
  await sleep(2400);
  if ((await page.getByTestId('demo').count()) !== 0) problems.push(`${device.name}: the demo did not end`);
  expectPiece(await pieceOn(page, 'e1'), 'wk', 'e1 after the demo');

  await open(page, 'panel=0&fen=r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1%20w%20-%20-%200%207');
  await harness(page, 'newGame');
  await sleep(300);
  await shot(page, '13-new-game-glide');
  await sleep(1400);
  const back = await page.locator('[data-testid^="piece-"]').count();
  if (back !== 32) problems.push(`${device.name}: ${back} pieces after a new game`);
  await shot(page, '14-new-game');

  // the brass sparkle on a square
  await harness(page, 'sparkleAt', ['e2']);
  await sleep(260);
  await shot(page, '15-sparkle');

  // 12. the layout regions, outlined, and the dev panel
  await open(page, 'regions=1');
  await shot(page, '16-regions');

  // 13. the board turned for black
  await open(page, 'panel=0&side=b');
  await shot(page, '17-flipped');
  const fa1 = await page.getByTestId('sq-a1').boundingBox();
  const fh8 = await page.getByTestId('sq-h8').boundingBox();
  if (!fa1 || !fh8 || !(fa1.y < fh8.y && fa1.x > fh8.x)) problems.push(`${device.name}: the board did not turn for black`);
  await page.close();
}

/** prefers-reduced-motion: glides become short fades; the game still plays and nothing errors */
async function reducedMotion(browser: Browser): Promise<void> {
  const device: Device = { name: 'reduced-motion', width: 1180, height: 820, touch: false, S: 91 };
  current = device.name;
  sounds = [];
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const page = await context.newPage();
  watch(page, device);
  const cdp = await context.newCDPSession(page);
  await open(page, 'panel=0');
  await tap(page, device, 'e2');
  await tap(page, device, 'e4');
  await sleep(60);
  await shot(page, '01-mid-fade');
  await sleep(400);
  expectPiece(await pieceOn(page, 'e4'), 'wp', 'e4');
  await drag(page, cdp, device, 'd7', 'd5');
  await sleep(400);
  await tap(page, device, 'e4');
  await tap(page, device, 'd5');
  await sleep(500);
  expectPiece(await pieceOn(page, 'd5'), 'wp', 'd5 (capture)');
  await harness(page, 'wobbleAt', 'd5');
  await sleep(600);
  await shot(page, '02-tilt');
  await context.close();
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  for (const device of DEVICES) {
    if (only && device.name !== only) continue;
    const context = await browser.newContext({
      viewport: { width: device.width, height: device.height },
      deviceScaleFactor: 2,
      hasTouch: device.touch,
      isMobile: false,
    });
    await run(device, context);
    await context.close();
  }
  if (!only || only === 'reduced') await reducedMotion(browser);
  await browser.close();
  if (problems.length) {
    console.error(`dev-shots: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`dev-shots: clean. Pictures in ${outDir}`);
}

await main();
