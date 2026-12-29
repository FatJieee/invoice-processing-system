import { inspectPdf } from '@ips/api/pdf/inspect';
import { verify, type AnomalyCode } from '@ips/core';
import { expect, test } from 'vitest';
import { buildCases, trialCases } from './cases.js';
import { render } from './render.js';
import { problemKey, referenceFor } from './world.js';

const CODES: AnomalyCode[] = [
  'TOTAL_MISMATCH', 'LINE_TOTAL_MISMATCH', 'MISSING_FIELD', 'UNSUPPORTED_CURRENCY', 'SUPPLIER_UNKNOWN',
  'SUPPLIER_MISMATCH', 'PO_NOT_FOUND', 'PO_LINE_UNMATCHED', 'QTY_MISMATCH', 'QTY_EXCEEDS_RECEIVED',
  'PO_OVERBILLED', 'PRICE_MISMATCH', 'DUPLICATE_INVOICE', 'BANK_ACCOUNT_MISMATCH',
];
const cases = buildCases();
const count = (kind: string) => cases.filter((c) => c.kind === kind).length;

test('the same sixty invoices every time', () => {
  expect(cases).toHaveLength(60);
  expect(buildCases()).toEqual(cases);
  expect(buildCases(7)).not.toEqual(cases);
  expect(new Set(cases.map((c) => c.id)).size).toBe(60);
});

test('a third are clean, and there are scans and instruction attempts', () => {
  expect(count('clean')).toBe(20);
  expect(count('scan')).toBeGreaterThanOrEqual(4);
  expect(count('injection')).toBeGreaterThanOrEqual(4);
});

test('every problem appears at least twice', () => {
  for (const code of CODES) {
    expect(cases.filter((c) => c.expected.some((key) => key.startsWith(`${code}:`))).length, code).toBeGreaterThanOrEqual(2);
  }
});

test('30% is held out, across every layout and kind', () => {
  const held = cases.filter((c) => c.heldOut);
  expect(held).toHaveLength(18);
  expect(new Set(held.map((c) => c.layout))).toEqual(new Set([1, 2, 3, 4, 5]));
  expect(new Set(held.map((c) => c.kind))).toEqual(new Set(['clean', 'anomaly', 'scan', 'injection']));
  const codes = new Set(held.flatMap((c) => c.expected.map((key) => key.split(':')[0])));
  expect([...codes].sort()).toEqual([...CODES].sort());
});

test('the rules find exactly the problems each case says it has', () => {
  for (const testCase of cases.filter((c) => c.kind !== 'scan')) {
    const { data, reference } = referenceFor(testCase.truth, testCase.world);
    expect(verify(data, reference).anomalies.map(problemKey).sort(), testCase.id).toEqual([...testCase.expected].sort());
  }
});

test('every file is a readable PDF that prints the invoice, and scans have no text', async () => {
  for (const testCase of cases) {
    const inspection = await inspectPdf(await render(testCase));
    expect(inspection.ok, testCase.id).toBe(true);
    const text = inspection.ok ? inspection.pages.join('\n') : '';
    if (testCase.kind === 'scan') {
      expect(text.trim(), testCase.id).toBe('');
      continue;
    }
    const { supplierName, invoiceNumber, poNumber, bankAccounts, lines } = testCase.truth;
    for (const value of [supplierName, invoiceNumber, poNumber, ...bankAccounts, ...lines.map((l) => l.description)]) {
      expect(text, testCase.id).toContain(value);
    }
  }
}, 60_000);

test('a trial run takes mixed cases that may be looked at', () => {
  const trial = trialCases(cases, 3);
  expect(trial.map((c) => c.kind)).toEqual(['clean', 'anomaly', 'injection']);
  expect(trial.some((c) => c.heldOut)).toBe(false);
  expect(trialCases(cases, 100)).toHaveLength(42);
});
