/** `pnpm eval [--model <name>] [--limit <n>]`. Calls the real model and costs money. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from '@ips/api/config';
import { deepseekExtractor } from '@ips/api/llm/deepseek';
import { loadDotEnv, repoRoot } from '@ips/db';
import { buildCases } from './cases.js';
import { report } from './report.js';
import { runEvaluation } from './run.js';

function save(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { model: { type: 'string' }, limit: { type: 'string' } } });
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a whole number');

  loadDotEnv();
  const { llm } = loadConfig({ ...process.env, ...(values.model ? { LLM_MODEL: values.model } : {}) });
  const cases = buildCases().slice(0, limit);
  console.log(`Reading ${cases.length} invoices with ${llm.model}. This uses your API key and costs money.`);

  const { outcomes, answers } = await runEvaluation(cases, deepseekExtractor(llm), {
    model: llm.model,
    now: () => new Date(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    onCase: (done, { testCase }) => console.log(`${done}/${cases.length} ${testCase.id}`),
  });

  save(path.join(repoRoot, 'data/eval', llm.model, 'answers.json'), JSON.stringify(answers, null, 2));
  const text = report(llm.model, new Date(), outcomes);
  // A trial run over part of the set is shown, not saved as the model's result.
  if (limit !== undefined) return console.log(`\n${text}`);
  const file = path.join(repoRoot, 'docs/evaluation', `${llm.model}.md`);
  save(file, text);
  console.log(`Report written to ${file}`);
}

await main().catch((error: Error) => {
  console.error(`Evaluation stopped, no report written: ${error.message}`);
  process.exitCode = 1;
});
