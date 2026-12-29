import type { InvoiceExtractor } from '@ips/api/llm/extractor';
import { costMicroUsd } from '@ips/api/llm/pricing';
import { readInvoice } from '@ips/api/llm/read';
import { inspectPdf } from '@ips/api/pdf/inspect';
import { verify } from '@ips/core';
import type { Case } from './cases.js';
import type { Outcome } from './metrics.js';
import { render } from './render.js';
import { problemKey, referenceFor } from './world.js';

/** The model cannot be used at all, so scores would mean nothing. */
export class EvaluationAborted extends Error {}

export type RunOptions = {
  model: string;
  now(): Date;
  sleep(ms: number): Promise<void>;
  onCase?(done: number, outcome: Outcome): void;
};

export async function runEvaluation(cases: Case[], extractor: InvoiceExtractor, options: RunOptions) {
  const outcomes: Outcome[] = [];
  const answers: { id: string; content: string }[] = [];
  let answered = false;

  for (const testCase of cases) {
    const inspection = await inspectPdf(await render(testCase));
    if (!inspection.ok) throw new Error(`${testCase.id} is not a readable PDF`);
    const outcome: Outcome = { testCase, data: null, problems: [], costMicroUsd: 0 };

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
          answers.push({ id: testCase.id, content: result.content });
          outcome.costMicroUsd += costMicroUsd(options.model, result.usage, options.now());
        },
      });
      if (read.ok) {
        const { data, reference } = referenceFor(read.parsed.data, testCase.world);
        outcome.data = data;
        outcome.problems = verify(data, reference).anomalies.map(problemKey);
      } else if (read.reason === 'llm_rejected' || (read.reason === 'llm_unavailable' && !answered)) {
        throw new EvaluationAborted(lastError);
      }
    }

    outcomes.push(outcome);
    options.onCase?.(outcomes.length, outcome);
  }
  return { outcomes, answers };
}
