import { parseExtraction, type ParsedExtraction } from '@ips/shared';
import type { CallResult, InvoiceExtractor } from './extractor.js';

const TRANSPORT_DELAYS_MS = [1000, 4000, 16000];
const MAX_BAD_OUTPUTS = 2;

export type CallOutcome = 'ok' | 'invalid_output' | 'transport_error';

export type ReadHooks = {
  sleep(ms: number): Promise<void>;
  /** False when the answer is no longer wanted. */
  beforeCall(): Promise<boolean>;
  /** Told about every attempt, so each can be recorded and costed. */
  onCall(result: CallResult, outcome: CallOutcome): Promise<void>;
};

export type ReadResult =
  | { ok: true; parsed: Extract<ParsedExtraction, { ok: true }> }
  | { ok: false; reason: 'llm_rejected' | 'llm_unavailable' | 'invalid_output' | 'abandoned' };

/** Asks the model for the fields of one invoice, with the retry rules. */
export async function readInvoice(extractor: InvoiceExtractor, pages: string[], hooks: ReadHooks): Promise<ReadResult> {
  let transportFailures = 0;
  let badOutputs = 0;
  for (;;) {
    if (!(await hooks.beforeCall())) return { ok: false, reason: 'abandoned' };
    const result = await extractor.call(pages);

    if (result.kind === 'error') {
      await hooks.onCall(result, 'transport_error');
      if (!result.retryable) return { ok: false, reason: 'llm_rejected' };
      const delay = TRANSPORT_DELAYS_MS[transportFailures++];
      if (delay === undefined) return { ok: false, reason: 'llm_unavailable' };
      await hooks.sleep(delay);
      continue;
    }

    // Anything but a normal stop may be cut short, so it is not parsed at all.
    const parsed = result.finishReason === 'stop' ? parseExtraction(result.content) : null;
    await hooks.onCall(result, parsed?.ok ? 'ok' : 'invalid_output');
    if (parsed?.ok) return { ok: true, parsed };
    if (++badOutputs >= MAX_BAD_OUTPUTS) return { ok: false, reason: 'invalid_output' };
  }
}
