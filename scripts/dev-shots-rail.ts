// Dev screenshots of everything beside the board in a real browser (chromium, device scale 2), at
// 1440 x 900 (mouse), 1180 x 820 and 820 x 1180 (touch). Every rail scene of src/dev/railScenes.ts is
// shot, then the controls are driven: Ask Ollie tap and hold, the tiles, the nudge and the owl, New
// game's two taps, the knob's 2 second hold, the picker, practice pegs, the tray, the badge tucking
// into the Secrets button, a press.
// Checks: zero console errors or warnings, page errors, failed requests or requests to another origin;
// every visible [data-kid-target] at least 60 x 60 and at least 12 from its visible neighbours; nothing
// of the rail on the board; no page scroll.
//
//   npx vite --port 5199 --strictPort &
// Also: the artwork fallbacks (the owl photo and the medallion blocked: the card says "Ollie" and the
// medallions turn to brass discs) and a reduced-motion pass. --extra adds the other iPad sizes of
// DESIGN.md 2.2 (Safari 1180 x 746, iPad 10.2, iPad Pro 12.9).
//
//   npx tsx scripts/dev-shots-rail.ts [--url=http://localhost:5199] [--only=<device>] [--scene=<scene>] [--scenes-only] [--extra]
import { chromium } from '@playwright/test';
import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENES } from '../src/dev/railSceneNames';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'screenshots', 'dev');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const base = arg('url') ?? 'http://localhost:5199';
const only = arg('only');
const onlyScene = arg('scene');
const scenesOnly = process.argv.includes('--scenes-only');
const extra = process.argv.includes('--extra');

interface Device {
  name: string;
  width: number;
  height: number;
  touch: boolean;
}

const DEVICES: Device[] = [
  { name: 'desktop', width: 1440, height: 900, touch: false },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true },
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true },
];

/** --extra: the other sizes of DESIGN.md 2.2, scenes only */
const EXTRA_DEVICES: Device[] = [
  { name: 'safari-landscape', width: 1180, height: 746, touch: true },
  { name: 'ipad-10', width: 1080, height: 810, touch: true },
  { name: 'ipad-pro', width: 1366, height: 1024, touch: true },
  { name: 'safari-portrait', width: 820, height: 1106, touch: true },
];

const problems: string[] = [];
let current = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function problem(text: string): void {
  problems.push(`${current}: ${text}`);
}

function watch(page: Page, blocked: RegExp | null = null): void {
  const origin = new URL(base).origin;
  page.on('console', (msg) => {
    // the fallback check blocks the artwork on purpose
    if (blocked && blocked.test(msg.location().url ?? '')) return;
    if (msg.type() === 'error' || msg.type() === 'warning') problem(`console.${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problem(`page error: ${err.message}`));
  page.on('requestfailed', (req) => {
    if (blocked?.test(req.url())) return;
    problem(`request failed: ${req.url()} ${req.failure()?.errorText ?? ''}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) problem(`HTTP ${res.status()}: ${res.url()}`);
  });
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) problem(`request to another origin: ${url}`);
  });
}

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`${base}/?${query}`);
  await page.getByTestId('board').waitFor();
  await page.getByTestId('coach-card').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await sleep(650);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(outDir, `rail-${current}-${name}.png`) });
}

async function centreOf(page: Page, testId: string): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId(testId).first().boundingBox();
  if (!box) throw new Error(`${current}: no ${testId}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function tap(page: Page, device: Device, testId: string): Promise<void> {
  const c = await centreOf(page, testId);
  if (device.touch) await page.touchscreen.tap(c.x, c.y);
  else await page.mouse.click(c.x, c.y);
}

/** press and hold at an element, then release (touch through CDP so it is a real touch pointer) */
async function hold(page: Page, cdp: CDPSession, device: Device, testId: string, ms: number, during?: () => Promise<void>): Promise<void> {
  const c = await centreOf(page, testId);
  if (device.touch) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
    await sleep(ms);
    if (during) await during();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await sleep(ms);
    if (during) await during();
    await page.mouse.up();
  }
}

async function visible(page: Page, testId: string): Promise<boolean> {
  const el = page.getByTestId(testId).first();
  return (await el.count()) > 0 && (await el.isVisible());
}

function expect(ok: boolean, text: string): void {
  if (!ok) problem(text);
}

/** layout rules on whatever is on screen now */
async function checkLayout(page: Page, device: Device, label: string): Promise<void> {
  const report = await page.evaluate(() => {
    type R = { x: number; y: number; w: number; h: number; name: string };
    const rectOf = (el: Element, name: string): R => {
      const b = el.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height, name };
    };
    const nameOf = (el: Element) => el.getAttribute('data-testid') ?? el.className.toString().split(' ').slice(0, 2).join('.');
    const opacity = (el: Element | null): number => {
      let o = 1;
      for (let e = el; e && e instanceof HTMLElement; e = e.parentElement) o *= Number(getComputedStyle(e).opacity || '1');
      return o;
    };
    // a kid target counts when it is enabled, mostly opaque and on top at its centre
    const kids: R[] = [];
    for (const el of document.querySelectorAll('[data-kid-target]')) {
      if ((el as HTMLButtonElement).disabled) continue;
      const r = rectOf(el, nameOf(el));
      if (r.w === 0 || r.h === 0) continue;
      if (opacity(el) < 0.5) continue;
      const top = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2);
      if (!top || !(top === el || el.contains(top))) continue;
      kids.push(r);
    }
    const board = document.querySelector('[data-testid="board"]');
    const boardRect = board ? rectOf(board, 'board') : null;
    // the parts of the rail that must stay off the board
    const parts: R[] = [];
    const sel =
      '.opponent-row, .quiet > *, .coach-card, .ask-wrap, .prompt, .ask-slot, .shelf-button, .shelf-label, .badge-wrap, .tray, .corner, .captured-piece, .whisper, .knob';
    for (const el of document.querySelectorAll(sel)) {
      const r = rectOf(el, nameOf(el));
      if (r.w && r.h && opacity(el) > 0.05) parts.push(r);
    }
    const doc = document.documentElement;
    return { kids, boardRect, parts, scroll: [doc.scrollWidth, doc.scrollHeight, window.innerWidth, window.innerHeight] };
  });

  for (const k of report.kids) {
    if (k.w < 59.5 || k.h < 59.5) problem(`${label}: kid target ${k.name} is ${k.w.toFixed(1)} x ${k.h.toFixed(1)}`);
  }
  for (let i = 0; i < report.kids.length; i++) {
    for (let j = i + 1; j < report.kids.length; j++) {
      const a = report.kids[i];
      const b = report.kids[j];
      const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
      const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
      const gap = Math.hypot(dx, dy);
      if (gap < 11.5) problem(`${label}: kid targets ${a.name} and ${b.name} are ${gap.toFixed(1)} apart`);
    }
  }
  const B = report.boardRect;
  if (!B) problem(`${label}: no board`);
  else {
    for (const p of report.parts) {
      const ix = Math.min(p.x + p.w, B.x + B.w) - Math.max(p.x, B.x);
      const iy = Math.min(p.y + p.h, B.y + B.h) - Math.max(p.y, B.y);
      if (ix > 0.5 && iy > 0.5) problem(`${label}: ${p.name} overlaps the board by ${ix.toFixed(1)} x ${iy.toFixed(1)}`);
    }
  }
  const [sw, sh, w, h] = report.scroll;
  if (sw > w || sh > h) problem(`${label}: the page scrolls (${sw} x ${sh})`);
  void device;
}

async function scenes(page: Page, device: Device): Promise<void> {
  for (const scene of SCENES) {
    if (onlyScene && scene !== onlyScene) continue;
    await open(page, `harness=rail&scene=${scene}&panel=0`);
    if (scene === 'badge') await sleep(250);
    await shot(page, scene);
    await checkLayout(page, device, scene);
  }
}

async function interactions(page: Page, cdp: CDPSession, device: Device): Promise<void> {
  // Ask Ollie: a tap opens the tiles, a second tap closes them
  await open(page, 'harness=rail&scene=rest&panel=0');
  await tap(page, device, 'ask-coach');
  await sleep(400);
  for (const id of ['tile-safe', 'tile-hint', 'tile-why', 'tile-take']) expect(await visible(page, id), `a tap on Ask Ollie did not show ${id}`);
  expect((await page.getByTestId('coach-line').innerText()).includes('Tap a question'), 'the card does not say "Tap a question."');
  await shot(page, 'i-ask-tap');
  await checkLayout(page, device, 'ask tap');
  await tap(page, device, 'ask-coach');
  await sleep(400);
  expect(!(await visible(page, 'tile-safe')), 'a second tap did not close the tiles');

  // with the microphone off a hold is a tap
  await hold(page, cdp, device, 'ask-coach', 520);
  await sleep(350);
  expect(await visible(page, 'tile-hint'), 'a hold with the microphone off did not open the tiles');

  // a tile: Ollie thinks, then speaks with marks on the board
  await tap(page, device, 'tile-safe');
  await sleep(250);
  expect((await page.getByTestId('ask-coach').getAttribute('data-state')) === 'thinking', 'a tile did not make Ask Ollie think');
  await shot(page, 'i-thinking');
  await sleep(1300);
  expect((await page.getByTestId('ask-coach').getAttribute('data-state')) === 'speaking', 'Ollie did not speak after a tile');
  expect((await page.getByTestId('mark-arrow').count()) > 0, 'no marks on the board with the answer');
  await shot(page, 'i-speaking');
  // a press while speaking stops him and closes the card
  await tap(page, device, 'ask-coach');
  await sleep(400);
  expect((await page.getByTestId('coach-line').count()) === 0, 'a press while speaking did not close the card');

  // with the microphone ready a hold listens while held
  await open(page, 'harness=rail&scene=tiles-mic&panel=0');
  await tap(page, device, 'ask-coach');
  await sleep(300);
  await hold(page, cdp, device, 'ask-coach', 900, async () => {
    expect((await page.getByTestId('ask-coach').getAttribute('data-state')) === 'listening', 'a hold with the microphone ready did not listen');
    await shot(page, 'i-listening');
  });
  await sleep(250);
  expect((await page.getByTestId('ask-coach').getAttribute('data-state')) === 'thinking', 'releasing the hold did not move on to thinking');

  // the nudge: no marks at first; a tap on the owl shows them
  await open(page, 'harness=rail&scene=nudge&panel=0');
  expect((await page.getByTestId('mark-arrow').count()) === 0, 'the nudge drew marks before he looked');
  await tap(page, device, 'owl');
  await sleep(450);
  expect((await page.getByTestId('mark-arrow').count()) === 1 && (await page.getByTestId('mark-danger').count()) === 1, 'tapping the owl did not show the marks');
  await shot(page, 'i-owl-show');
  await tap(page, device, 'nudge-retry');
  await sleep(500);
  expect(await visible(page, 'ask-coach'), 'Ask Ollie did not come back after "Try another square"');

  // New game asks twice during a game
  await open(page, 'harness=rail&scene=rest&panel=0');
  await tap(page, device, 'shelf-new');
  await sleep(300);
  expect((await page.getByText('Start over?').count()) === 1, 'the first tap on New game did not ask "Start over?"');
  await shot(page, 'i-new-game-ask');
  await tap(page, device, 'shelf-new');
  await sleep(1300);
  expect(await visible(page, 'side-w'), 'the second tap did not start a new game with the side picker');
  await shot(page, 'i-new-game');

  // the knob: a short tap does nothing, a 2 s hold opens the corner, a tap on the board closes it
  await open(page, 'harness=rail&scene=rest&panel=0');
  await hold(page, cdp, device, 'knob', 250);
  await sleep(300);
  expect(!(await visible(page, 'corner')), 'a short tap on the knob opened the corner');
  await hold(page, cdp, device, 'knob', 1000, async () => {
    await shot(page, 'i-knob-hold');
  });
  await sleep(300);
  expect(!(await visible(page, 'corner')), 'releasing the knob early still opened the corner');
  await hold(page, cdp, device, 'knob', 2200);
  await sleep(450);
  expect(await visible(page, 'corner'), 'a 2 s hold did not open the corner');
  await checkLayout(page, device, 'corner open');
  const board = await page.getByTestId('board').boundingBox();
  if (board) {
    if (device.touch) await page.touchscreen.tap(board.x + board.width / 2, board.y + board.height / 2);
    else await page.mouse.click(board.x + board.width / 2, board.y + board.height / 2);
  }
  await sleep(450);
  expect(!(await visible(page, 'corner')), 'a tap on the board did not close the corner');

  // the opponent picker
  await tap(page, device, 'level-token');
  await sleep(450);
  expect(await visible(page, 'opponent-2'), 'tapping the token did not show the picker');
  await tap(page, device, 'opponent-2');
  await sleep(400);
  expect((await page.getByTestId('opponent-row').innerText()).includes('Curious Fox'), 'picking Curious Fox did not change the opponent');

  // practice: pegs, and back to the game
  await tap(page, device, 'shelf-practice');
  await sleep(700);
  expect((await page.getByTestId('peg').count()) === 2, 'practice does not show two pegs');
  expect((await page.getByTestId('opponent-row').innerText()).includes('Practice'), 'the opponent row does not read "Practice"');
  await tap(page, device, 'shelf-practice');
  await sleep(500);
  expect((await page.getByTestId('peg').count()) === 0, '"Back to my game" did not leave practice');

  // the tray
  await tap(page, device, 'shelf-secrets');
  await sleep(450);
  expect(await visible(page, 'secrets-tray'), 'the Secrets button did not open the tray');
  expect((await page.getByTestId('tray-empty').count()) === 3, 'the tray does not show three empty hollows');
  await checkLayout(page, device, 'tray open');
  await tap(page, device, 'tray-close');
  await sleep(450);
  expect(!(await visible(page, 'secrets-tray')), 'closing the tray did not close it');

  // a press: the button sinks 2px while held
  await hold(page, cdp, device, 'shelf-practice', 120, async () => {
    const t = await page.getByTestId('shelf-practice').evaluate((el) => getComputedStyle(el).transform);
    expect(t.includes('2)') || t.includes(', 2'), `a pressed shelf button did not sink (transform ${t})`);
    await shot(page, 'i-pressed');
  });
  await sleep(200);

  // the badge: a brass glint as it arrives; it stays 6 s, then the medallion floats down into the
  // Secrets button, which glints
  await page.goto(`${base}/?harness=rail&scene=badge&panel=0`);
  await page.getByTestId('badge').waitFor();
  const shown = Date.now();
  await sleep(300);
  await shot(page, 'i-badge-arrive');
  await sleep(Math.max(0, 6000 + 420 - (Date.now() - shown)));
  await shot(page, 'i-badge-tuck');
  await sleep(Math.max(0, 6000 + 1050 - (Date.now() - shown)));
  await shot(page, 'i-badge-glint');
  await sleep(500);
  expect(!(await visible(page, 'badge')), 'the badge did not tuck away after 6 s');
}

/** the artwork fails: the card shows "Ollie" in Fraunces and every medallion is a brass disc */
async function fallbacks(context: BrowserContext): Promise<void> {
  const page = await context.newPage();
  const blocked = /coach-owl|discovery-medallion/;
  watch(page, blocked);
  await page.route(blocked, (route) => route.abort());
  await open(page, 'harness=rail&scene=badge&panel=0');
  await sleep(400);
  const word = await page.locator('.owl-fallback').first().innerText().catch(() => '');
  expect(word === 'Ollie', `the card shows "${word}" when the owl photo fails, not "Ollie"`);
  expect((await page.locator('.medallion-fallback').count()) >= 2, 'the medallions did not turn to brass discs when the artwork failed');
  await shot(page, 'i-fallback');
  await page.close();
}

/** prefers-reduced-motion: the same screens, nothing breathing, nothing broken */
async function reducedMotion(device: Device, context: BrowserContext): Promise<void> {
  const page = await context.newPage();
  watch(page);
  for (const scene of ['tiles', 'badge', 'listening', 'tray'] as const) {
    await open(page, `harness=rail&scene=${scene}&panel=0`);
    await checkLayout(page, device, `reduced motion ${scene}`);
  }
  await shot(page, 'i-reduced-tray');
  await page.close();
}

async function run(device: Device, context: BrowserContext, scenesOnlyHere: boolean): Promise<void> {
  current = device.name;
  const page = await context.newPage();
  watch(page);
  const cdp = await context.newCDPSession(page);
  await scenes(page, device);
  if (!onlyScene && !scenesOnly && !scenesOnlyHere) {
    await interactions(page, cdp, device);
    await fallbacks(context);
  }
  await page.close();
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const devices = extra ? [...DEVICES, ...EXTRA_DEVICES] : DEVICES;
  for (const device of devices) {
    if (only && device.name !== only) continue;
    const options = { viewport: { width: device.width, height: device.height }, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: false };
    const context = await browser.newContext(options);
    // tsx keeps function names with a __name helper; functions passed to page.evaluate need it too
    await context.addInitScript({ content: 'window.__name = (f) => f;' });
    await run(device, context, EXTRA_DEVICES.includes(device));
    await context.close();
    if (device.name === 'ipad-landscape' && !onlyScene && !scenesOnly) {
      const reduced = await browser.newContext({ ...options, reducedMotion: 'reduce' });
      await reduced.addInitScript({ content: 'window.__name = (f) => f;' });
      current = 'reduced-motion';
      await reducedMotion(device, reduced);
      await reduced.close();
    }
  }
  await browser.close();
  if (problems.length) {
    console.error(`dev-shots-rail: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`dev-shots-rail: clean. Pictures in ${outDir}/rail-*.png`);
}

await main();
