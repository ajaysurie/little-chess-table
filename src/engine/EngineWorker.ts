// One Stockfish worker: handshake, one search at a time, stop, restart once (DESIGN.md 6.2).
// Transport-agnostic so unit tests drive the real engine in Node through the same code.
import type { EngineLine } from '../chess/types';
import { sanOf } from '../chess/rules';
import { parseBestmove, parseInfo, parseOption } from './uci';
import type { InfoLine } from './uci';
import type { EngineTransport, SearchRequest, SearchResult, TransportFactory, UciOption } from './types';

export interface EngineWorkerOptions {
  /** MB, clamped to the printed range */
  hash: number;
  /** no `uciok` within this many ms counts as a failure (spec: 8 s) */
  handshakeTimeoutMs?: number;
  /** no `bestmove` within movetime + this many ms counts as a failure (spec: 3 s) */
  graceMs?: number;
}

export interface SearchOptions {
  /** default true: stop the running search and drop queued ones. false: wait in line. */
  supersede?: boolean;
}

interface Job {
  req: SearchRequest;
  resolve: (r: SearchResult | null) => void;
  cancelled: boolean;
  retried: boolean;
}

interface Sink {
  lines: Map<number, InfoLine>;
  onBest: (best: string | null) => void;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class EngineWorker {
  readonly name: string;
  private readonly factory: TransportFactory;
  private readonly hash: number;
  private readonly handshakeTimeoutMs: number;
  private readonly graceMs: number;

  private transport: EngineTransport | null = null;
  private generation = 0;
  private readonly options = new Map<string, UciOption>();
  private readonly sent = new Map<string, string>();
  private uciokWaiter: (() => void) | null = null;
  private readyWaiters: Array<() => void> = [];
  private sink: Sink | null = null;
  private failHandler: (() => void) | null = null;

  private bootPromise: Promise<void> | null = null;
  private failures = 0;
  private down = false;

  private queue: Job[] = [];
  private running: Job | null = null;
  private pumping = false;

  constructor(name: string, factory: TransportFactory, opts: EngineWorkerOptions) {
    this.name = name;
    this.factory = factory;
    this.hash = opts.hash;
    this.handshakeTimeoutMs = opts.handshakeTimeoutMs ?? 8000;
    this.graceMs = opts.graceMs ?? 3000;
  }

  /** Starts the engine once. Resolves when it is ready, or when it has been given up on. */
  start(): Promise<void> {
    if (!this.bootPromise) this.bootPromise = this.boot();
    return this.bootPromise;
  }

  get isDown(): boolean {
    return this.down;
  }

  get isReady(): boolean {
    return this.transport !== null && !this.down;
  }

  /** The option ranges the engine printed after `uci`. */
  option(name: string): UciOption | undefined {
    return this.options.get(name);
  }

  /** `ucinewgame` then `isready`, after any running search has stopped. */
  async newGame(): Promise<void> {
    await this.start();
    if (this.down) return;
    this.cancelAll();
    await this.waitIdle();
    if (this.down || !this.transport) return;
    this.post('ucinewgame');
    await this.isReady_();
  }

  /** Runs one search. Resolves null when superseded, or when the engine is down. */
  search(req: SearchRequest, opts: SearchOptions = {}): Promise<SearchResult | null> {
    return new Promise((resolve) => {
      const job: Job = { req, resolve, cancelled: false, retried: false };
      if (opts.supersede !== false) this.cancelAll();
      this.queue.push(job);
      void this.pump();
    });
  }

  /** Stops whatever is running and drops anything queued. */
  cancelAll(): void {
    for (const q of this.queue) {
      q.cancelled = true;
      q.resolve(null);
    }
    this.queue = [];
    if (this.running && !this.running.cancelled) {
      this.running.cancelled = true;
      this.post('stop');
    }
  }

  dispose(): void {
    this.cancelAll();
    this.down = true;
    this.transport?.terminate();
    this.transport = null;
  }

  // ---------------------------------------------------------------- internals

  private async boot(): Promise<void> {
    let ok = await this.connect();
    if (!ok) {
      this.failures++;
      ok = await this.connect();
    }
    if (!ok) this.markDown();
  }

  private markDown(): void {
    this.down = true;
    this.transport?.terminate();
    this.transport = null;
    for (const q of this.queue) q.resolve(null);
    this.queue = [];
  }

  private connect(): Promise<boolean> {
    this.transport?.terminate();
    this.transport = null;
    this.sent.clear();
    this.sink = null;
    this.readyWaiters = [];
    const gen = ++this.generation;
    let transport: EngineTransport;
    try {
      transport = this.factory();
    } catch {
      return Promise.resolve(false);
    }
    this.transport = transport;
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), this.handshakeTimeoutMs);
      transport.listen(
        (line) => {
          if (gen !== this.generation) return;
          this.onLine(line);
        },
        () => {
          if (gen !== this.generation) return;
          if (!settled) finish(false);
          else this.failHandler?.();
        },
      );
      this.uciokWaiter = () => {
        this.uciokWaiter = null;
        this.setOption('Hash', this.hash);
        this.isReady_().then(() => finish(true));
      };
      try {
        transport.post('uci');
      } catch {
        finish(false);
      }
    });
  }

  private onLine(raw: string): void {
    for (const line of raw.split('\n')) {
      const l = line.trim();
      if (!l) continue;
      if (l.startsWith('info ')) {
        if (!this.sink || this.running?.cancelled) continue;
        const info = parseInfo(l);
        if (info) this.sink.lines.set(info.multipv, info);
        continue;
      }
      if (l.startsWith('bestmove')) {
        const best = parseBestmove(l);
        const sink = this.sink;
        this.sink = null;
        sink?.onBest(best ?? null);
        continue;
      }
      if (l === 'readyok') {
        this.readyWaiters.shift()?.();
        continue;
      }
      if (l === 'uciok') {
        this.uciokWaiter?.();
        continue;
      }
      if (l.startsWith('option name ')) {
        const opt = parseOption(l);
        if (opt) this.options.set(opt.name, opt);
      }
    }
  }

  private post(cmd: string): void {
    try {
      this.transport?.post(cmd);
    } catch {
      this.failHandler?.();
    }
  }

  private isReady_(): Promise<void> {
    return new Promise((resolve) => {
      this.readyWaiters.push(resolve);
      this.post('isready');
    });
  }

  /** Sets an option, clamped to the printed range. Sends only when the value changes. */
  private setOption(name: string, value: number | boolean): void {
    const opt = this.options.get(name);
    if (!opt) return;
    let v: string;
    if (typeof value === 'boolean') v = value ? 'true' : 'false';
    else {
      let n = Math.round(value);
      if (opt.min !== undefined) n = Math.max(opt.min, n);
      if (opt.max !== undefined) n = Math.min(opt.max, n);
      v = String(n);
    }
    if (this.sent.get(name) === v) return;
    this.sent.set(name, v);
    this.post(`setoption name ${name} value ${v}`);
  }

  private waitIdle(): Promise<void> {
    return new Promise((resolve) => {
      const check = (): void => {
        if (!this.running && !this.pumping) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      await this.start();
      while (this.queue.length > 0) {
        const job = this.queue.shift() as Job;
        if (job.cancelled) continue;
        if (this.down) {
          job.resolve(null);
          continue;
        }
        this.running = job;
        const result = await this.run(job);
        this.running = null;
        job.resolve(job.cancelled ? null : result);
      }
    } finally {
      this.running = null;
      this.pumping = false;
    }
  }

  private run(job: Job): Promise<SearchResult | null> {
    const req = job.req;
    if (!this.transport) return Promise.resolve(null);
    this.setOption('MultiPV', req.multipv ?? 1);
    this.setOption('UCI_ShowWDL', req.wdl ?? false);
    if (req.elo !== undefined) {
      this.setOption('UCI_LimitStrength', true);
      this.setOption('UCI_Elo', req.elo);
    } else {
      this.setOption('UCI_LimitStrength', false);
    }
    const started = now();
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: SearchResult | null): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.failHandler = null;
        resolve(r);
      };
      const fail = (): void => {
        if (done) return;
        this.sink = null;
        this.failHandler = null;
        clearTimeout(timer);
        done = true;
        void this.recover(job).then(resolve);
      };
      const timer = setTimeout(fail, req.movetime + this.graceMs);
      this.failHandler = fail;
      const lines = new Map<number, InfoLine>();
      this.sink = {
        lines,
        onBest: (best) => finish(this.buildResult(req, lines, best, started)),
      };
      this.post(`position fen ${req.fen}`);
      this.post(`go depth ${Math.max(1, Math.round(req.depth))} movetime ${Math.max(10, Math.round(req.movetime))}`);
    });
  }

  /** A search failed: restart once, then retry the search once. After a second failure, give up. */
  private async recover(job: Job): Promise<SearchResult | null> {
    this.failures++;
    if (this.failures > 1) {
      this.markDown();
      return null;
    }
    const ok = await this.connect();
    if (!ok) {
      this.markDown();
      return null;
    }
    if (job.cancelled || job.retried) return null;
    job.retried = true;
    return this.run(job);
  }

  private buildResult(req: SearchRequest, lines: Map<number, InfoLine>, best: string | null, started: number): SearchResult {
    const sorted = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l);
    const out: EngineLine[] = sorted.map((l) => {
      const uci = l.pv[0];
      const line: EngineLine = { uci, san: sanOf(req.fen, uci), scoreCp: l.scoreCp, pv: l.pv, depth: l.depth };
      if (l.mate !== undefined) line.mate = l.mate;
      if (l.wdl) line.wdl = l.wdl;
      return line;
    });
    const depth = sorted.reduce((d, l) => Math.max(d, l.depth), 0);
    return { fen: req.fen, lines: out, bestmove: best, depth, timeMs: now() - started };
  }
}

/** Browser transport: a classic worker at a fixed URL beside its wasm (DESIGN.md 9.7 trap 7). */
export function workerTransport(url: string): EngineTransport {
  const w = new Worker(url);
  return {
    post: (cmd) => w.postMessage(cmd),
    listen: (onLine, onError) => {
      w.onmessage = (e: MessageEvent) => {
        if (typeof e.data === 'string') onLine(e.data);
      };
      w.onerror = (e: ErrorEvent) => {
        e.preventDefault();
        onError(e);
      };
    },
    terminate: () => w.terminate(),
  };
}
