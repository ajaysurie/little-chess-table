// Writes src/data/practice-starter.json: 30 engine-checked practice positions, 6 per tier with one of
// each type per tier, so the first sets never wait for the generator (DESIGN.md 8.4). Seeds are fixed,
// so a rerun gives the same file. Run: npx tsx scripts/build-practice.ts
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { engineVerdict } from '../src/practice/engineCheck';
import { generate } from '../src/practice/generate';
import { PRACTICE_TYPES, TIERS } from '../src/practice/types';
import type { PracticePosition } from '../src/practice/types';
import { nodeEngine } from './lib/nodeEngine';

const OUT = fileURLToPath(new URL('../src/data/practice-starter.json', import.meta.url));
/** Seeds tried per type and tier before the script gives up. */
const MAX_SEEDS = 3000;

async function main(): Promise<void> {
  const engine = await nodeEngine('practice', 32);
  const positions: PracticePosition[] = [];
  const fens = new Set<string>();
  try {
    for (const tier of TIERS) {
      for (const type of PRACTICE_TYPES) {
        const first = tier * 100_000 + PRACTICE_TYPES.indexOf(type) * 10_000 + 1;
        const rejected: Record<string, number> = {};
        let found: PracticePosition | null = null;
        for (let seed = first; seed < first + MAX_SEEDS && !found; seed++) {
          const { position } = generate({ type, tier, seed });
          if (!position || fens.has(position.fen)) continue;
          // a fresh hash for each position keeps the result independent of what was searched before
          await engine.newGame();
          const verdict = await engineVerdict(position, engine);
          if (verdict.ok) found = position;
          else rejected[verdict.reason ?? 'unknown'] = (rejected[verdict.reason ?? 'unknown'] ?? 0) + 1;
        }
        if (!found) throw new Error(`no ${type} position at tier ${tier} within ${MAX_SEEDS} seeds`);
        fens.add(found.fen);
        positions.push(found);
        console.log(`tier ${tier} ${type.padEnd(11)} ${found.fen}   engine rejected ${JSON.stringify(rejected)}`);
      }
    }
  } finally {
    engine.dispose();
  }
  writeFileSync(OUT, `[\n${positions.map((p) => `  ${JSON.stringify(p)}`).join(',\n')}\n]\n`);
  console.log(`wrote ${positions.length} positions to ${OUT}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
