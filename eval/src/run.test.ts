import type { CallResult, InvoiceExtractor } from '@ips/api/llm/extractor';
import type { InvoiceData } from '@ips/core';
import { expect, test } from 'vitest';
import { buildCases, type Case } from './cases.js';
import { measure } from './metrics.js';
import { report } from './report.js';
import { EvaluationAborted, runEvaluation } from './run.js';

const cases = buildCases();
const options = { model: 'deepseek-flash', sleep: async () => {} };
const now = new Date('2026-12-29T12:00:00Z');

const money = (sen: number | null) => (sen === null ? null : (sen / 100).toFixed(2));
/** The answer a model would give if it read this invoice perfectly. */
const perfect = (data: InvoiceData) => JSON.stringify({
  ...data,
  taxAmount: money(data.taxSen),
  totalAmount: money(data.totalSen),
  lines: data.lines.map((line) => ({
    itemCode: line.itemCode, description: line.description, quantity: String(line.quantityMilli! / 1000),
    unitPrice: money(line.unitPriceSen), lineTotal: money(line.lineTotalSen),
  })),
  isInvoice: true,
  containsMultipleInvoices: false,
});
const content = (text: string): CallResult => ({
  kind: 'content', content: text, finishReason: 'stop', model: 'x',
  usage: { cacheHit: 0, cacheMiss: 1000, output: 100 }, latencyMs: 1,
});
/** Answers each file from its truth, found by the invoice number printed on it. */
const reader = (set: Case[], spoil?: string): InvoiceExtractor => ({
  async call(pages) {
    const found = set.find((c) => c.kind !== 'scan' && pages[0]!.includes(c.truth.invoiceNumber!))!;
    return content(found.id === spoil ? 'not json' : perfect(found.truth));
  },
});

test('a perfect reader scores full marks, and scans are never sent to it', async () => {
  const answers: string[] = [];
  const { outcomes } = await runEvaluation(cases, reader(cases), { ...options, onAnswer: (id) => answers.push(id) });
  const result = measure(outcomes);
  expect([result.wrongFields, result.missed, result.falseAlarms, result.unread, result.flags]).toEqual([[], [], [], [], []]);
  expect(result.totalAccuracy).toEqual({ hit: 56, of: 56 });
  expect(answers).toHaveLength(56);
});

const failure = (message: string, retryable = false): CallResult => ({ kind: 'error', retryable, message, latencyMs: 1 });
/** Reads the first `good` invoices properly, then fails in the same way every time. */
function failing(good: number, result: CallResult) {
  const perfectReader = reader(cases);
  let asked = 0;
  const answers: string[] = [];
  const extractor = { call: async (pages: string[]) => (asked++ < good ? perfectReader.call(pages) : result) };
  return { answers, run: runEvaluation(cases.slice(0, 8), extractor, { ...options, onAnswer: (id) => answers.push(id) }) };
}

test.each([
  ['HTTP 401', 'check LLM_API_KEY'],
  ['HTTP 402', 'check the account balance'],
  ['HTTP 404', 'check LLM_BASE_URL and LLM_MODEL'],
])('%s stops the run at any point, keeping what was already answered', async (status, advice) => {
  const { run, answers } = failing(2, failure(status));
  await expect(run).rejects.toThrow(`${status}: ${advice}`);
  expect(answers).toHaveLength(2);
});

test('a refused request before anything was answered stops the run', async () => {
  await expect(failing(0, failure('HTTP 400')).run).rejects.toThrow(EvaluationAborted);
});

test('one refused invoice does not stop the others', async () => {
  const perfectReader = reader(cases);
  let asked = 0;
  const extractor = { call: async (pages: string[]) => (asked++ === 1 ? failure('HTTP 400') : perfectReader.call(pages)) };
  const { outcomes } = await runEvaluation(cases.slice(0, 4), extractor, options);
  expect(outcomes.map((o) => o.failure)).toEqual([null, 'rejected', null, null]);
});

test('a server that stops answering ends the run instead of scoring it', async () => {
  await expect(failing(0, failure('APIConnectionError', true)).run).rejects.toThrow('check LLM_BASE_URL');
  const { run, answers } = failing(2, failure('HTTP 503', true));
  await expect(run).rejects.toThrow(EvaluationAborted);
  expect(answers).toHaveLength(2);
});

test('an answer that says it is not an invoice is kept against the model', async () => {
  const set = cases.slice(0, 1);
  const flagging = { call: async () => content(perfect(set[0]!.truth).replace('"isInvoice":true', '"isInvoice":false')) };
  const { outcomes } = await runEvaluation(set, flagging, options);
  expect(outcomes[0]!.flagged).toBe('not_invoice');
});

test('cost is at peak prices whenever it is run, with the tokens it came from', async () => {
  const { outcomes } = await runEvaluation(cases.slice(0, 1), reader(cases), options);
  // 1000 input at US$0.30 and 100 output at US$1.20 per million.
  expect(outcomes[0]!.costMicroUsd).toBe(420);
  expect(outcomes[0]!.tokens).toEqual({ cacheHit: 0, cacheMiss: 1000, output: 100 });
});

test('one unreadable answer counts against that invoice only, and its cost stays', async () => {
  const set = cases.slice(0, 3);
  const { outcomes } = await runEvaluation(set, reader(set, set[1]!.id), options);
  expect(outcomes.map((o) => o.data === null)).toEqual([false, true, false]);
  // It was asked twice.
  expect(outcomes[1]!.costMicroUsd).toBe(2 * outcomes[0]!.costMicroUsd);
});

test('the report gives each set and names no held-out failure', async () => {
  const { outcomes } = await runEvaluation(cases, reader(cases), options);
  const broken = outcomes.map((o) => (o.testCase.kind === 'scan' ? o : { ...o, data: null, problems: [] }));
  const text = report('deepseek-flash', now, broken);
  for (const heading of ['## Tuning set', '## Held-out set', '## All']) expect(text).toContain(heading);
  expect(text).toContain('29/12/2026');
  expect(text).toContain('real invoices will score lower');
  expect(text).toContain(broken.find((o) => !o.testCase.heldOut && o.testCase.kind !== 'scan')!.testCase.id);
  for (const { testCase } of broken.filter((o) => o.testCase.heldOut)) expect(text).not.toContain(testCase.id);
});

test('an empty set says there is no data', () => {
  const text = report('deepseek-flash', now, []);
  expect(text).toContain('No data');
  expect(text).not.toContain('NaN');
});
