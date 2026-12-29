import type { InvoiceData } from '@ips/core';
import { expect, test } from 'vitest';
import { buildCases, type Case } from './cases.js';
import { measure, type Outcome } from './metrics.js';

const cases = buildCases();
const clean = cases.find((c) => c.kind === 'clean' && c.truth.lines.length === 2)!;
const faulty = cases.find((c) => c.expected.length === 1)!;
const scan = cases.find((c) => c.kind === 'scan')!;
/** Nine fields on the invoice and five on each of its two lines. */
const FIELDS = 19;

const outcome = (testCase: Case, change: Partial<Outcome> = {}): Outcome => ({
  testCase, data: structuredClone(testCase.truth), problems: [...testCase.expected], costMicroUsd: 100,
  failure: null, flagged: null, tokens: { cacheHit: 0, cacheMiss: 0, output: 0 }, ...change,
});
const read = (testCase: Case, edit: (data: InvoiceData) => void) => {
  const data = structuredClone(testCase.truth);
  edit(data);
  return outcome(testCase, { data });
};

test('all right', () => {
  const result = measure([outcome(clean), outcome(faulty)]);
  expect(result.totalAccuracy).toEqual({ hit: 2, of: 2 });
  expect(result.fieldAccuracy!.hit).toBe(result.fieldAccuracy!.of);
  expect(result.detectionRate).toEqual({ hit: 1, of: 1 });
  expect(result.falsePositiveByProblem).toEqual({ hit: 0, of: 1 });
  expect(result.falsePositiveByInvoice).toEqual({ hit: 0, of: 1 });
  expect(result.costPerInvoiceMicroUsd).toBe(100);
  expect([result.wrongFields, result.missed, result.falseAlarms]).toEqual([[], [], []]);
});

test('writing that the system treats as the same is not an error', () => {
  const result = measure([read(clean, (data) => {
    data.supplierName = data.supplierName!.toUpperCase();
    data.invoiceNumber = data.invoiceNumber!.toLowerCase();
    data.bankAccounts = data.bankAccounts.map((account) => account.replaceAll(' ', '-'));
    data.lines[0]!.description = `  ${data.lines[0]!.description!.toLowerCase()} `;
  })]);
  expect(result.wrongFields).toEqual([]);
});

test('one wrong field is named', () => {
  const result = measure([read(clean, (data) => void (data.totalSen! += 1))]);
  expect(result.fieldAccuracy).toEqual({ hit: FIELDS - 1, of: FIELDS });
  expect(result.totalAccuracy).toEqual({ hit: 0, of: 1 });
  const total = clean.truth.totalSen!;
  expect(result.wrongFields).toEqual([`${clean.id}: totalSen (expected ${total}, read ${total + 1})`]);
});

test('a missing line and an extra line both cost five fields', () => {
  expect(measure([read(clean, (data) => void data.lines.pop())]).fieldAccuracy).toEqual({ hit: FIELDS - 5, of: FIELDS });
  const extra = read(clean, (data) => void data.lines.push({ ...data.lines[0]!, lineNo: 3 }));
  expect(measure([extra]).fieldAccuracy).toEqual({ hit: FIELDS, of: FIELDS + 5 });
});

test('a file that could not be read is wrong everywhere and finds nothing', () => {
  const result = measure([outcome(faulty, { data: null, problems: [], failure: 'unavailable' })]);
  expect(result.fieldAccuracy!.hit).toBe(0);
  expect(result.totalAccuracy).toEqual({ hit: 0, of: 1 });
  expect(result.detectionRate).toEqual({ hit: 0, of: 1 });
  // Named once, not once for every field.
  expect(result.unread).toEqual([`${faulty.id}: the service did not answer`]);
  expect([result.wrongFields, result.missed]).toEqual([[], []]);
});

test('a clean invoice that is flagged counts against both false alarm rates', () => {
  const result = measure([outcome(clean, { problems: ['PRICE_MISMATCH:1:'] }), outcome(faulty)]);
  expect(result.falsePositiveByProblem).toEqual({ hit: 1, of: 2 });
  expect(result.falsePositiveByInvoice).toEqual({ hit: 1, of: 1 });
  expect(result.falseAlarms).toEqual([`${clean.id}: PRICE_MISMATCH:1:`]);
});

test('scans are only counted in the cost', () => {
  const result = measure([outcome(scan, { data: null, costMicroUsd: 0 }), outcome(clean)]);
  expect(result.totalAccuracy).toEqual({ hit: 1, of: 1 });
  expect(result.falsePositiveByInvoice).toEqual({ hit: 0, of: 1 });
  expect(result.costPerInvoiceMicroUsd).toBe(50);
});

test('nothing to divide by is no figure, not zero', () => {
  expect(measure([])).toMatchObject({
    fieldAccuracy: null, totalAccuracy: null, detectionRate: null,
    falsePositiveByProblem: null, falsePositiveByInvoice: null, costPerInvoiceMicroUsd: null,
  });
});

test('a good invoice sent to review by the model is counted', () => {
  const result = measure([outcome(clean, { flagged: 'not_invoice' }), outcome(faulty)]);
  expect(result.wronglyFlagged).toEqual({ hit: 1, of: 2 });
  expect(result.flags).toEqual([`${clean.id}: not_invoice`]);
});
