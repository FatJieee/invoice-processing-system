import { expect, test } from 'vitest';
import { appendNewPages } from './copies.js';

test('pages drawn after the view was enlarged are added to it, once each', () => {
  const drawn = ['one'];
  const shown: string[] = [];
  const sync = () => appendNewPages(drawn, shown.length, (page) => shown.push(page));

  sync();
  drawn.push('two', 'three');
  sync();
  sync();

  expect(shown).toEqual(['one', 'two', 'three']);
});
