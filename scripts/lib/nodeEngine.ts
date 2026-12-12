// Node transport for the real Stockfish 19 lite single-threaded build, so unit tests run the
// same EngineWorker code the app runs in the browser. The engine runs in its own Node process
// (the package's documented spawn mode) and speaks UCI over stdin and stdout.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { EngineWorker } from '../../src/engine/EngineWorker';
import type { EngineTransport } from '../../src/engine/types';

const require = createRequire(import.meta.url);
const findEngine = (require('stockfish') as { findEngine(v: string): string }).findEngine;
const enginePath = findEngine('lite-single');

export function nodeTransport(): EngineTransport {
  const child = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'ignore'] });
  let onLine: (line: string) => void = () => {};
  let onError: (err: unknown) => void = () => {};
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    let i: number;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (line) onLine(line);
    }
  });
  child.on('error', (e) => onError(e));
  child.stdin.on('error', () => {
    /* the process was killed */
  });
  return {
    post: (cmd) => {
      if (!child.killed) child.stdin.write(cmd + '\n');
    },
    listen: (line, err) => {
      onLine = line;
      onError = err;
    },
    terminate: () => {
      onLine = () => {};
      child.kill();
    },
  };
}

/** A started EngineWorker on the real engine. */
export async function nodeEngine(name = 'test', hash = 16): Promise<EngineWorker> {
  const w = new EngineWorker(name, nodeTransport, { hash });
  await w.start();
  return w;
}
