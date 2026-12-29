import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Case } from './cases.js';
import { render } from './render.js';

/** The PDFs and what each should give, to look at when a result is surprising. */
export async function writeDataSet(cases: Case[], dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  for (const testCase of cases) writeFileSync(path.join(dir, `${testCase.id}.pdf`), await render(testCase));
  writeFileSync(path.join(dir, 'truth.json'), JSON.stringify(cases, null, 2));
}
