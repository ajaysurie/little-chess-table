// Builds src/data/openings.json from the lichess chess-openings TSV files at a pinned commit
// (DESIGN.md 8.6, licence CC0-1.0). Each row's moves are replayed with chess.js, the same library the app
// uses, so the keys match the app's own FENs. The app never fetches this data at runtime.
//
//   npx tsx scripts/build-openings.ts
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { fenKey } from '../src/chess/rules';

const COMMIT = '48a8c0e733facfdc9a3723fe882e51ec28014074';
const PARTS = ['a', 'b', 'c', 'd', 'e'] as const;
const OUT = fileURLToPath(new URL('../src/data/openings.json', import.meta.url));

interface Row {
  eco: string;
  name: string;
  pgn: string;
  plies: number;
}

async function download(part: string): Promise<string> {
  const url = `https://raw.githubusercontent.com/lichess-org/chess-openings/${COMMIT}/${part}.tsv`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

function parse(part: string, text: string): { eco: string; name: string; pgn: string }[] {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines[0] !== 'eco\tname\tpgn') throw new Error(`${part}.tsv: unexpected header "${lines[0]}"`);
  return lines.slice(1).map((line, i) => {
    const [eco, name, pgn] = line.split('\t');
    if (!eco || !name || !pgn) throw new Error(`${part}.tsv line ${i + 2}: expected three columns`);
    return { eco, name, pgn };
  });
}

async function main(): Promise<void> {
  const byKey = new Map<string, Row>();
  let rows = 0;
  let duplicates = 0;
  for (const part of PARTS) {
    for (const r of parse(part, await download(part))) {
      rows++;
      const chess = new Chess();
      chess.loadPgn(r.pgn);
      const key = fenKey(chess.fen());
      const row: Row = { ...r, plies: chess.history().length };
      const seen = byKey.get(key);
      if (seen) {
        duplicates++;
        // the same position under two names: keep the shorter way there, then the first listed
        if (row.plies < seen.plies) byKey.set(key, row);
        continue;
      }
      byKey.set(key, row);
    }
  }
  const keys = [...byKey.keys()].sort();
  const body = keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify([byKey.get(k)!.eco, byKey.get(k)!.name])}`);
  writeFileSync(OUT, `{\n${body.join(',\n')}\n}\n`);
  console.log(`openings.json: ${keys.length} positions from ${rows} rows (${duplicates} repeated positions)`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
