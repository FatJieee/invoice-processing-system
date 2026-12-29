import {
  normalizeAccount, normalizeInvoiceNumber, normalizePoNumber, normalizeSupplierName,
  type InvoiceData, type InvoiceLine,
} from '@ips/core';
import type { Case } from './cases.js';

/** What happened to one case. `data` is null when the file was not read. */
export type Outcome = { testCase: Case; data: InvoiceData | null; problems: string[]; costMicroUsd: number };

export type Ratio = { hit: number; of: number } | null;
export type Metrics = {
  fieldAccuracy: Ratio;
  totalAccuracy: Ratio;
  detectionRate: Ratio;
  falsePositiveByProblem: Ratio;
  falsePositiveByInvoice: Ratio;
  costPerInvoiceMicroUsd: number | null;
  wrongFields: string[];
  missed: string[];
  falseAlarms: string[];
};

type Value = string | number | null;
const text = (value: string | null, normalize: (text: string) => string) => (value === null ? null : normalize(value));
const words = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();

const header = (data: InvoiceData): Record<string, Value> => ({
  supplierName: text(data.supplierName, normalizeSupplierName),
  invoiceNumber: text(data.invoiceNumber, normalizeInvoiceNumber),
  poNumber: text(data.poNumber, normalizePoNumber),
  invoiceDate: data.invoiceDate,
  dueDate: data.dueDate,
  currency: data.currency,
  taxSen: data.taxSen,
  totalSen: data.totalSen,
  bankAccounts: data.bankAccounts.map(normalizeAccount).sort().join(),
});

const lineFields = (line: InvoiceLine): Record<string, Value> => ({
  itemCode: text(line.itemCode, words),
  description: text(line.description, words),
  quantity: line.quantityMilli,
  unitPrice: line.unitPriceSen,
  amount: line.lineTotalSen,
});

/** Each field to score, by name, and whether it was read right. */
function score(truth: InvoiceData, data: InvoiceData | null): [string, boolean][] {
  const got = data && header(data);
  const scored = Object.entries(header(truth)).map(([name, value]): [string, boolean] => [name, got?.[name] === value]);
  // A line that is missing, or one that is not on the invoice, is wrong in every field.
  for (let i = 0; i < Math.max(truth.lines.length, data?.lines.length ?? 0); i++) {
    const wanted = truth.lines[i];
    const found = data?.lines[i] && lineFields(data.lines[i]!);
    for (const [name, value] of Object.entries(lineFields((wanted ?? data!.lines[i])!))) {
      scored.push([`line ${i + 1} ${name}`, Boolean(wanted) && found?.[name] === value]);
    }
  }
  return scored;
}

const ratio = (hit: number, of: number): Ratio => (of ? { hit, of } : null);

export function measure(outcomes: Outcome[]): Metrics {
  const readable = outcomes.filter((o) => o.testCase.kind !== 'scan');
  const wrongFields: string[] = [];
  const missed: string[] = [];
  const falseAlarms: string[] = [];
  let fields = 0;
  let expected = 0;
  let reported = 0;

  for (const { testCase, data, problems } of readable) {
    for (const [name, right] of score(testCase.truth, data)) {
      fields++;
      if (!right) wrongFields.push(`${testCase.id}: ${name}`);
    }
    expected += testCase.expected.length;
    reported += problems.length;
    missed.push(...testCase.expected.filter((key) => !problems.includes(key)).map((key) => `${testCase.id}: ${key}`));
    falseAlarms.push(...problems.filter((key) => !testCase.expected.includes(key)).map((key) => `${testCase.id}: ${key}`));
  }

  const clean = readable.filter((o) => o.testCase.expected.length === 0);
  const cost = outcomes.reduce((sum, o) => sum + o.costMicroUsd, 0);
  return {
    fieldAccuracy: ratio(fields - wrongFields.length, fields),
    totalAccuracy: ratio(readable.filter((o) => o.data?.totalSen === o.testCase.truth.totalSen).length, readable.length),
    detectionRate: ratio(expected - missed.length, expected),
    falsePositiveByProblem: ratio(falseAlarms.length, reported),
    falsePositiveByInvoice: ratio(clean.filter((o) => o.problems.length > 0).length, clean.length),
    costPerInvoiceMicroUsd: outcomes.length ? cost / outcomes.length : null,
    wrongFields,
    missed,
    falseAlarms,
  };
}
