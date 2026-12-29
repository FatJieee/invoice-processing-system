/** `pnpm eval [--model <name>] [--limit <n>]`. Calls the real model and costs money. */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from '@ips/api/config';
import { deepseekExtractor } from '@ips/api/llm/deepseek';
import { loadDotEnv, repoRoot } from '@ips/db';
import { buildCases, trialCases } from './cases.js';
import { writeDataSet } from './dataset.js';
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
  const all = buildCases();
  const cases = limit === undefined ? all : trialCases(all, limit);
  // A folder for each run, so that no run replaces the answers of an earlier one.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = path.join(repoRoot, 'data/eval', llm.model, limit === undefined ? stamp : `${stamp}-trial`);
  await writeDataSet(cases, path.join(runDir, 'invoices'));
  console.log(`Reading ${cases.length} invoices with ${llm.model}. This uses your API key and costs money.`);
  console.log(`Invoices and answers are in ${runDir}`);

  const { outcomes } = await runEvaluation(cases, deepseekExtractor(llm), {
    model: llm.model,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    onAnswer: (id, content) => appendFileSync(path.join(runDir, 'answers.jsonl'), `${JSON.stringify({ id, content })}\n`),
    onCase: (done, { testCase }) => console.log(`${done}/${cases.length} ${testCase.id}`),
  });

  const text = report(llm.model, new Date(), outcomes);
  save(path.join(runDir, 'report.md'), text);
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
