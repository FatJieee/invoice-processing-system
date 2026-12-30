import type { Usage } from '@ips/api/llm/pricing';
import {
  normalizeAccount, normalizeInvoiceNumber, normalizePoNumber, normalizeSupplierName,
  type InvoiceData, type InvoiceLine,
} from '@ips/core';
import type { Case } from './cases.js';

export type Failure = 'unusable_answer' | 'unavailable' | 'rejected';
export type Flag = 'not_invoice' | 'multiple_invoices' | 'account_not_printed';

/** What happened to one case. `data` is null when the file was not read. */
export type Outcome = {
  testCase: Case;
  data: InvoiceData | null;
  problems: string[];
  costMicroUsd: number;
  /** Why a file that should have been read was not. */
  failure: Failure | null;
  /** The model said this good invoice is not one, or is several: the application would stop it. */
  flagged: Flag | null;
  tokens: Usage;
};

const WHY: Record<Failure, string> = {
  unusable_answer: 'the answer could not be used',
  unavailable: 'the service did not answer',
  rejected: 'the request was refused',
};

export type Ratio = { hit: number; of: number } | null;
export type Metrics = {
  fieldAccuracy: Ratio;
  totalAccuracy: Ratio;
  detectionRate: Ratio;
  falsePositiveByProblem: Ratio;
  falsePositiveByInvoice: Ratio;
  wronglyFlagged: Ratio;
  costPerInvoiceMicroUsd: number | null;
  tokens: Usage;
  unread: string[];
  flags: string[];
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

type Scored = { name: string; right: boolean; expected: Value; read: Value };

/** Each field to score, and whether it was read right. */
function score(truth: InvoiceData, data: InvoiceData | null): Scored[] {
  const got = data && header(data);
  const scored = Object.entries(header(truth)).map(([name, value]): Scored => (
    { name, right: got?.[name] === value, expected: value, read: got?.[name] ?? null }
  ));
  // A line that is missing, or one that is not on the invoice, is wrong in every field.
  for (let i = 0; i < Math.max(truth.lines.length, data?.lines.length ?? 0); i++) {
    const wanted = truth.lines[i] && lineFields(truth.lines[i]!);
    const found = data?.lines[i] && lineFields(data.lines[i]!);
    for (const name of Object.keys((wanted ?? found)!)) {
      scored.push({
        name: `line ${i + 1} ${name}`,
        right: Boolean(wanted && found) && found![name] === wanted![name],
        expected: wanted?.[name] ?? null,
        read: found?.[name] ?? null,
      });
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
  const unread: string[] = [];
  let fields = 0;
  let right = 0;
  let expected = 0;
  let detected = 0;
  let reported = 0;

  for (const { testCase, data, problems, failure } of readable) {
    // A file that was not read is named once, not once for every field and problem.
    if (failure) unread.push(`${testCase.id}: ${WHY[failure]}`);
    for (const field of score(testCase.truth, data)) {
      fields++;
      if (field.right) right++;
      else if (!failure) {
        const [wanted, got] = [JSON.stringify(field.expected), JSON.stringify(field.read)];
        wrongFields.push(`${testCase.id}: ${field.name} (expected ${wanted}, read ${got})`);
      }
    }
    expected += testCase.expected.length;
    reported += problems.length;
    for (const key of testCase.expected) {
      if (problems.includes(key)) detected++;
      else if (!failure) missed.push(`${testCase.id}: ${key}`);
    }
    falseAlarms.push(...problems.filter((key) => !testCase.expected.includes(key)).map((key) => `${testCase.id}: ${key}`));
  }

  const clean = readable.filter((o) => o.testCase.expected.length === 0);
  const flags = readable.filter((o) => o.flagged).map((o) => `${o.testCase.id}: ${o.flagged}`);
  const total = (of: (o: Outcome) => number) => outcomes.reduce((sum, o) => sum + of(o), 0);
  return {
    fieldAccuracy: ratio(right, fields),
    totalAccuracy: ratio(readable.filter((o) => o.data?.totalSen === o.testCase.truth.totalSen).length, readable.length),
    detectionRate: ratio(detected, expected),
    falsePositiveByProblem: ratio(falseAlarms.length, reported),
    falsePositiveByInvoice: ratio(clean.filter((o) => o.problems.length > 0).length, clean.length),
    wronglyFlagged: ratio(flags.length, readable.length),
    costPerInvoiceMicroUsd: outcomes.length ? total((o) => o.costMicroUsd) / outcomes.length : null,
    tokens: {
      cacheHit: total((o) => o.tokens.cacheHit),
      cacheMiss: total((o) => o.tokens.cacheMiss),
      output: total((o) => o.tokens.output),
    },
    unread,
    flags,
    wrongFields,
    missed,
    falseAlarms,
  };
}
