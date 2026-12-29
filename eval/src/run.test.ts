import type { CallResult, InvoiceExtractor } from '@ips/api/llm/extractor';
import type { InvoiceData } from '@ips/core';
import { expect, test } from 'vitest';
import { buildCases, type Case } from './cases.js';
import { measure } from './metrics.js';
import { report } from './report.js';
import { EvaluationAborted, runEvaluation } from './run.js';

const cases = buildCases();
const options = { model: 'deepseek-flash', now: () => new Date('2026-12-29T12:00:00Z'), sleep: async () => {} };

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
  const { outcomes, answers } = await runEvaluation(cases, reader(cases), options);
  const result = measure(outcomes);
  expect([result.wrongFields, result.missed, result.falseAlarms]).toEqual([[], [], []]);
  expect(result.totalAccuracy).toEqual({ hit: 56, of: 56 });
  expect(answers).toHaveLength(56);
});

test('a refused request stops the run and says only why', async () => {
  const refused = { call: async (): Promise<CallResult> => ({ kind: 'error', retryable: false, message: 'HTTP 401', latencyMs: 1 }) };
  await expect(runEvaluation(cases, refused, options)).rejects.toThrow(new EvaluationAborted('HTTP 401'));
});

test('a server that never answers stops the run', async () => {
  const down = { call: async (): Promise<CallResult> => ({ kind: 'error', retryable: true, message: 'HTTP 503', latencyMs: 1 }) };
  await expect(runEvaluation(cases, down, options)).rejects.toThrow(EvaluationAborted);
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
  const text = report('deepseek-flash', options.now(), broken);
  for (const heading of ['## Tuning set', '## Held-out set', '## All']) expect(text).toContain(heading);
  expect(text).toContain('29/12/2026');
  expect(text).toContain('real invoices will score lower');
  expect(text).toContain(broken.find((o) => !o.testCase.heldOut && o.testCase.kind !== 'scan')!.testCase.id);
  for (const { testCase } of broken.filter((o) => o.testCase.heldOut)) expect(text).not.toContain(testCase.id);
});

test('an empty set says there is no data', () => {
  const text = report('deepseek-flash', options.now(), []);
  expect(text).toContain('No data');
  expect(text).not.toContain('NaN');
});
