import { expect, it } from 'vitest';
import { plainUrl } from '../../src/app/analytics';

it('never reports the name in the address', () => {
  expect(plainUrl('https://chess.example/?name=Sam#x')).toBe('https://chess.example/');
  expect(plainUrl('https://chess.example/#name=Sam')).toBe('https://chess.example/');
  expect(plainUrl('https://chess.example/')).toBe('https://chess.example/');
});
