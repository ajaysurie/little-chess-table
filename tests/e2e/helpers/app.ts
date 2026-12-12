// Drives the built app through the test hooks of DESIGN.md 9.5 and real pointer input.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { Chess } from 'chess.js';
import { touchDrag, touchHold } from './touchDrag';

export interface SctState {
  fen: string;
  machine: string;
  mode: string;
  level: number;
  lastOpponentMove?: string;
}

export interface SctMark {
  type: string;
  from?: string;
  to?: string;
  square?: string;
}

export const SHOTS_DIR = join(process.cwd(), 'screenshots');

export class App {
  readonly page: Page;
  readonly touch: boolean;
  readonly project: string;

  constructor(page: Page, info: TestInfo) {
    this.page = page;
    this.touch = Boolean(info.project.use.hasTouch);
    this.project = info.project.name;
  }

  /** Opens the app in test mode and waits for both engines (or their fallback). */
  async open(params: Record<string, string> = {}): Promise<void> {
    const q = new URLSearchParams({ test: '1', fast: '1', voice: 'mock', seed: '7', ...params });
    await this.page.goto(`/?${q.toString()}`);
    await this.page.waitForFunction(() => Boolean((window as unknown as { __sct?: unknown }).__sct), null, { timeout: 15_000 });
    await this.page.evaluate(() => (window as unknown as { __sct: { ready: Promise<void> } }).__sct.ready);
    await this.firstTouch();
  }

  /**
   * A real first touch on the bare table (left edge, mid height: no control there in any layout). A child's
   * first contact is always a real touch; browsers only start audio after one. Synthetic drags alone never
   * count as a user gesture, so tests that start with a drag call this first. It plays no sound.
   */
  async firstTouch(): Promise<void> {
    const vp = this.page.viewportSize();
    await this.tapAt(4, Math.round((vp?.height ?? 800) / 2));
  }

  state(): Promise<SctState> {
    return this.page.evaluate(() => (window as unknown as { __sct: { state(): SctState } }).__sct.state());
  }

  marks(): Promise<SctMark[]> {
    return this.page.evaluate(() => (window as unknown as { __sct: { marks(): SctMark[] } }).__sct.marks());
  }

  audioLog(): Promise<string[]> {
    return this.page.evaluate(() => [...(window as unknown as { __sct: { audioLog: string[] } }).__sct.audioLog]);
  }

  spoken(): Promise<string[]> {
    return this.page.evaluate(() => [...(window as unknown as { __sct: { spoken: string[] } }).__sct.spoken]);
  }

  /** Loads a position as a new game. The store switches synchronously, so no wait is needed. */
  async loadFen(fen: string, playerColour?: 'w' | 'b'): Promise<void> {
    const ok = await this.page.evaluate(
      ([f, c]) => {
        const sct = (window as unknown as { __sct: { loadFen(fen: string, o?: { playerColour?: 'w' | 'b' }): boolean } }).__sct;
        return sct.loadFen(f as string, c ? { playerColour: c as 'w' | 'b' } : undefined);
      },
      [fen, playerColour ?? ''] as const,
    );
    if (!ok) throw new Error(`loadFen refused ${fen}`);
  }

  async call(method: string, ...args: unknown[]): Promise<unknown> {
    return this.page.evaluate(
      ([m, a]) => {
        const sct = (window as unknown as { __sct: Record<string, (...x: unknown[]) => unknown> }).__sct;
        return sct[m as string](...(a as unknown[]));
      },
      [method, args] as const,
    );
  }

  square(sq: string): Locator {
    return this.page.getByTestId(`sq-${sq}`);
  }

  piece(sq: string): Locator {
    return this.page.getByTestId(`piece-${sq}`);
  }

  async center(sq: string): Promise<{ x: number; y: number }> {
    const box = await this.square(sq).boundingBox();
    if (!box) throw new Error(`no box for square ${sq}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  /** A tap with the project's input: touch on the iPad projects, the mouse on desktop. */
  async tapAt(x: number, y: number): Promise<void> {
    if (this.touch) await this.page.touchscreen.tap(x, y);
    else await this.page.mouse.click(x, y);
  }

  async tap(target: Locator): Promise<void> {
    await target.waitFor({ state: 'visible' });
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error('target has no box');
    await this.tapAt(box.x + box.width / 2, box.y + box.height / 2);
  }

  async tapSquare(sq: string): Promise<void> {
    const c = await this.center(sq);
    await this.tapAt(c.x, c.y);
  }

  /** Tap the piece, then tap the target square. */
  async tapMove(from: string, to: string): Promise<void> {
    await this.tapSquare(from);
    await this.tapSquare(to);
  }

  /** A real drag: mouse events on desktop, pointer events with pointerType 'touch' on the iPad projects. */
  async drag(from: string, to: string, opts: { holdAtEnd?: (page: Page) => Promise<void> } = {}): Promise<void> {
    const a = await this.center(from);
    const b = await this.center(to);
    if (this.touch) {
      await touchDrag(this.page, a, b, { beforeRelease: opts.holdAtEnd });
      return;
    }
    await this.page.mouse.move(a.x, a.y);
    await this.page.mouse.down();
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      await this.page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    }
    if (opts.holdAtEnd) await opts.holdAtEnd(this.page);
    await this.page.mouse.up();
  }

  /** Press and hold a control for `ms`. */
  async hold(target: Locator, ms: number): Promise<void> {
    await target.waitFor({ state: 'visible' });
    const box = await target.boundingBox();
    if (!box) throw new Error('target has no box');
    const p = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (this.touch) {
      await touchHold(this.page, p, ms);
      return;
    }
    await this.page.mouse.move(p.x, p.y);
    await this.page.mouse.down();
    await this.page.waitForTimeout(ms);
    await this.page.mouse.up();
  }

  async waitMachine(machine: string, timeout = 10_000): Promise<void> {
    await this.page.waitForFunction(
      (m) => (window as unknown as { __sct: { state(): SctState } }).__sct.state().machine === m,
      machine,
      { timeout },
    );
  }

  /** Choose a side at the start of a game ("Which pieces do you want?"). */
  async chooseSide(side: 'w' | 'b' = 'w'): Promise<void> {
    await this.tap(this.page.getByTestId(`side-${side}`));
    await this.page.waitForFunction(
      () => (window as unknown as { __sct: { state(): SctState } }).__sct.state().machine !== 'setup',
    );
  }

  /**
   * Waits until the opponent has answered: the machine is back on the player's turn (or the game is over)
   * and the last opponent move changed. Returns the move and how long it took.
   */
  async waitOpponent(prev: string | undefined, timeout = 8_000): Promise<{ uci: string; ms: number }> {
    const t0 = Date.now();
    await this.page.waitForFunction(
      (p) => {
        const s = (window as unknown as { __sct: { state(): SctState } }).__sct.state();
        return s.lastOpponentMove !== undefined && s.lastOpponentMove !== p && (s.machine === 'playerTurn' || s.machine === 'gameOver');
      },
      prev ?? null,
      { timeout },
    );
    const s = await this.state();
    return { uci: s.lastOpponentMove as string, ms: Date.now() - t0 };
  }

  async shot(name: string): Promise<string> {
    const dir = join(SHOTS_DIR, this.project);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `${name}.png`);
    await this.page.waitForTimeout(450);
    await this.page.screenshot({ path, animations: 'allow' });
    return path;
  }
}

/** True when `uci` is a legal move in `fen`. */
export function isLegal(fen: string, uci: string): boolean {
  const c = new Chess(fen);
  return c
    .moves({ verbose: true })
    .some((m) => m.from === uci.slice(0, 2) && m.to === uci.slice(2, 4) && (uci.length < 5 || m.promotion === uci[4]));
}

/** The FEN after a sequence of legal UCI moves. */
export function play(fen: string, ...ucis: string[]): string {
  const c = new Chess(fen);
  for (const u of ucis) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), ...(u[4] ? { promotion: u[4] } : {}) });
  return c.fen();
}
