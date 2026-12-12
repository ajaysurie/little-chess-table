// Practice generator worker (DESIGN.md 8.4). Answers each {id, seed, type, tier} request with a
// rule-checked candidate, or null after 600 tries. There is no engine in here: the main thread runs
// the engine checks through the analyst's puzzle profile.
//
// Create it with: new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' })
import { generate } from './generate';
import { PRACTICE_TYPES, TIERS } from './types';
import type { GeneratorRequest, GeneratorResponse } from './types';

/** The two members of the worker global this file uses, so it compiles under the DOM lib. */
interface GeneratorScope {
  onmessage: ((event: MessageEvent<GeneratorRequest>) => void) | null;
  postMessage(message: GeneratorResponse): void;
}

const scope = self as unknown as GeneratorScope;

scope.onmessage = (event) => {
  const req = event.data;
  const valid = PRACTICE_TYPES.includes(req.type) && TIERS.includes(req.tier) && Number.isFinite(req.seed);
  const { position, tries } = valid ? generate({ type: req.type, tier: req.tier, seed: req.seed }) : { position: null, tries: 0 };
  scope.postMessage({ id: req.id, seed: req.seed, type: req.type, tier: req.tier, position, tries });
};
