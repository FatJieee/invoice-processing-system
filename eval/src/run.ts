import type { InvoiceExtractor } from '@ips/api/llm/extractor';
import { costMicroUsd } from '@ips/api/llm/pricing';
import { readInvoice } from '@ips/api/llm/read';
import { inspectPdf } from '@ips/api/pdf/inspect';
import { accountsInText, isPrinted, uniqueAccounts, verify } from '@ips/core';
import type { Case } from './cases.js';
import type { Outcome } from './metrics.js';
import { render } from './render.js';
import { problemKey, referenceFor } from './world.js';

/** The model cannot be used at all, so scores would mean nothing. */
export class EvaluationAborted extends Error {}

/** A Monday at 02:00 UTC: everything is priced at peak, so that runs can be compared. */
const PEAK = new Date('2026-01-05T02:00:00Z');
const MAX_UNAVAILABLE_IN_A_ROW = 3;

export type RunOptions = {
  model: string;
  sleep(ms: number): Promise<void>;
  /** Called as each answer arrives, so that nothing paid for is lost if the run stops. */
  onAnswer?(id: string, content: string): void;
  onCase?(done: number, outcome: Outcome): void;
};

/** What to check, for the errors that no other invoice would get past. */
function advice(error: string): string {
  if (error === 'HTTP 401' || error === 'HTTP 403') return 'check LLM_API_KEY';
  if (error === 'HTTP 402') return 'check the account balance';
  if (error === 'HTTP 404') return 'check LLM_BASE_URL and LLM_MODEL';
  return error.startsWith('HTTP ') ? 'the service refused or failed the request' : 'check LLM_BASE_URL and the connection';
}
const stop = (error: string) => new EvaluationAborted(`${error}: ${advice(error)}`);
const AFFECTS_EVERY_INVOICE = /^HTTP (401|402|403|404)$/;

export async function runEvaluation(cases: Case[], extractor: InvoiceExtractor, options: RunOptions) {
  const outcomes: Outcome[] = [];
  let answered = false;
  let unavailable = 0;

  for (const testCase of cases) {
    const inspection = await inspectPdf(await render(testCase));
    if (!inspection.ok) throw new Error(`${testCase.id} is not a readable PDF`);
    const outcome: Outcome = {
      testCase, data: null, problems: [], costMicroUsd: 0, failure: null, flagged: null,
      tokens: { cacheHit: 0, cacheMiss: 0, output: 0 },
    };

    // As in the application, a page with no text is never sent to the model.
    if (inspection.pages.every((page) => page.trim() !== '')) {
      let lastError = '';
      const read = await readInvoice(extractor, inspection.pages, {
        sleep: options.sleep,
        beforeCall: async () => true,
        async onCall(result) {
          if (result.kind === 'error') {
            lastError = result.message;
            return;
          }
          answered = true;
          options.onAnswer?.(testCase.id, result.content);
          outcome.costMicroUsd += costMicroUsd(options.model, result.usage, PEAK);
          outcome.tokens.cacheHit += result.usage.cacheHit;
          outcome.tokens.cacheMiss += result.usage.cacheMiss;
          outcome.tokens.output += result.usage.output;
        },
      });
      if (read.ok) {
        const { data, reference } = referenceFor(read.parsed.data, testCase.world);
        outcome.data = data;
        // As in the application, the accounts in the text are checked too.
        const bankAccounts = uniqueAccounts([...accountsInText(inspection.pages), ...data.bankAccounts]);
        outcome.problems = verify({ ...data, bankAccounts }, reference).anomalies.map(problemKey);
        const invented = data.bankAccounts.some((account) => !isPrinted(account, inspection.pages));
        outcome.flagged = !read.parsed.isInvoice
          ? 'not_invoice'
          : read.parsed.multiple ? 'multiple_invoices' : invented ? 'account_not_printed' : null;
      } else if (read.reason === 'llm_rejected') {
        if (!answered || AFFECTS_EVERY_INVOICE.test(lastError)) throw stop(lastError);
        outcome.failure = 'rejected';
      } else if (read.reason === 'llm_unavailable') {
        if (!answered || unavailable + 1 >= MAX_UNAVAILABLE_IN_A_ROW) throw stop(lastError);
        outcome.failure = 'unavailable';
      } else {
        outcome.failure = 'unusable_answer';
      }
      unavailable = outcome.failure === 'unavailable' ? unavailable + 1 : 0;
    }

    outcomes.push(outcome);
    options.onCase?.(outcomes.length, outcome);
  }
  return { outcomes };
}
