import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { buildCases } from './cases.js';
import { writeDataSet } from './dataset.js';

test('the invoices and their ground truth are written where they can be looked at', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'eval-'));
  const set = buildCases().slice(0, 2);
  await writeDataSet(set, dir);
  expect(existsSync(path.join(dir, `${set[1]!.id}.pdf`))).toBe(true);
  const truth = JSON.parse(readFileSync(path.join(dir, 'truth.json'), 'utf8')) as { id: string; expected: string[] }[];
  expect(truth.map((c) => c.id)).toEqual(set.map((c) => c.id));
  rmSync(dir, { recursive: true });
});
