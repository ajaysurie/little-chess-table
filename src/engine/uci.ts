// UCI line parser and score conversion (DESIGN.md 6.2).
import type { UciOption } from './types';

export interface InfoLine {
  depth: number;
  multipv: number;
  /** centipawns from the side to move; mate scores already converted */
  scoreCp: number;
  mate?: number;
  wdl?: [number, number, number];
  pv: string[];
}

/** mate M -> sign(M) * (10000 - 10 * |M|) */
export function mateToCp(m: number): number {
  if (m === 0) return -10000;
  return Math.sign(m) * (10000 - 10 * Math.abs(m));
}

export function isMateScore(cp: number): boolean {
  return Math.abs(cp) >= 9000;
}

/** Parses an `info` line that carries a score and a pv. Returns null for anything else, and for bound lines. */
export function parseInfo(line: string): InfoLine | null {
  if (!line.startsWith('info ')) return null;
  if (line.includes(' lowerbound') || line.includes(' upperbound')) return null;
  const t = line.split(/\s+/);
  let depth = -1;
  let multipv = 1;
  let scoreCp: number | null = null;
  let mate: number | undefined;
  let wdl: [number, number, number] | undefined;
  let pv: string[] = [];
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        depth = Number(t[++i]);
        break;
      case 'multipv':
        multipv = Number(t[++i]);
        break;
      case 'score': {
        const kind = t[++i];
        const v = Number(t[++i]);
        if (kind === 'cp') scoreCp = v;
        else if (kind === 'mate') {
          mate = v;
          scoreCp = mateToCp(v);
        }
        break;
      }
      case 'wdl':
        wdl = [Number(t[i + 1]), Number(t[i + 2]), Number(t[i + 3])];
        i += 3;
        break;
      case 'pv':
        pv = t.slice(i + 1).filter(Boolean);
        i = t.length;
        break;
      default:
        break;
    }
  }
  if (depth < 0 || scoreCp === null || pv.length === 0 || !Number.isFinite(scoreCp)) return null;
  const out: InfoLine = { depth, multipv, scoreCp, pv };
  if (mate !== undefined) out.mate = mate;
  if (wdl) out.wdl = wdl;
  return out;
}

/** `bestmove e2e4 ponder e7e5` -> 'e2e4'; `bestmove (none)` -> null; other lines -> undefined */
export function parseBestmove(line: string): string | null | undefined {
  if (!line.startsWith('bestmove')) return undefined;
  const mv = line.split(/\s+/)[1];
  if (!mv || mv === '(none)' || mv === '0000') return null;
  return mv;
}

/** `option name UCI_Elo type spin default 1320 min 1320 max 3190` */
export function parseOption(line: string): UciOption | null {
  const m = /^option name (.+?) type (\S+)(.*)$/.exec(line);
  if (!m) return null;
  const opt: UciOption = { name: m[1], type: m[2] };
  const rest = m[3];
  const def = /\bdefault (\S*)/.exec(rest);
  const min = /\bmin (-?\d+)/.exec(rest);
  const max = /\bmax (-?\d+)/.exec(rest);
  if (def) opt.default = def[1];
  if (min) opt.min = Number(min[1]);
  if (max) opt.max = Number(max[1]);
  return opt;
}
