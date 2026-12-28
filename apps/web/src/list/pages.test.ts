import { expect, test } from 'vitest';
import { clampPage } from './pages.js';

test('a page that no longer exists becomes the last one that does', () => {
  expect(clampPage(2, 20)).toBe(1);
  expect(clampPage(3, 40)).toBe(2);
  expect(clampPage(2, 21)).toBe(2);
  expect(clampPage(2, 0)).toBe(1);
});
