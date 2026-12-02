import { beforeEach, expect, test } from 'vitest';
import { clearEntrySaved, hasEntrySaved, markEntrySaved } from './entrySavedNotice';

beforeEach(() => {
  clearEntrySaved('e1');
  clearEntrySaved('e2');
});

test('marks, checks without consuming (StrictMode-safe), and clears saved notices by entry id', () => {
  expect(hasEntrySaved('e1')).toBe(false);

  markEntrySaved('e1');
  // Pure read: calling hasEntrySaved twice (as in React StrictMode) must keep returning true.
  expect(hasEntrySaved('e1')).toBe(true);
  expect(hasEntrySaved('e1')).toBe(true);
  expect(hasEntrySaved('e2')).toBe(false);

  clearEntrySaved('e1');
  expect(hasEntrySaved('e1')).toBe(false);
});
