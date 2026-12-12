import { afterAll, describe, expect, it } from 'vitest';
import { generatePosition, ruleCheck } from '../../src/practice/generate';
import type { GeneratorRequest, GeneratorResponse, PracticeType, Tier } from '../../src/practice/types';

interface FakeScope {
  onmessage: ((event: MessageEvent<GeneratorRequest>) => void) | null;
  postMessage(message: GeneratorResponse): void;
}

const global = globalThis as { self?: unknown };
const before = global.self;
const posted: GeneratorResponse[] = [];
const scope: FakeScope = { onmessage: null, postMessage: (m) => posted.push(m) };

async function ask(req: GeneratorRequest): Promise<GeneratorResponse> {
  if (!scope.onmessage) {
    global.self = scope;
    await import('../../src/practice/generator.worker');
  }
  scope.onmessage!({ data: req } as MessageEvent<GeneratorRequest>);
  return posted[posted.length - 1];
}

afterAll(() => {
  global.self = before;
});

describe('generator worker protocol', () => {
  it('answers {id, seed, type, tier} with the seeded, rule-checked candidate', async () => {
    const res = await ask({ id: 7, seed: 3, type: 'save', tier: 2 });
    expect(res).toMatchObject({ id: 7, seed: 3, type: 'save', tier: 2 });
    expect(res.tries).toBeGreaterThan(0);
    expect(res.position).toEqual(generatePosition({ type: 'save', tier: 2, seed: 3 }));
    expect(ruleCheck(res.position!)).toBe(true);
  });

  it('answers a request it cannot serve with null instead of staying silent', async () => {
    const res = await ask({ id: 8, seed: 1, type: 'juggle' as PracticeType, tier: 9 as Tier });
    expect(res).toMatchObject({ id: 8, position: null, tries: 0 });
  });
});
