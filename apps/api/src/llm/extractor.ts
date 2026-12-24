import type { Usage } from './pricing.js';

export type CallResult =
  | { kind: 'content'; content: string; finishReason: string; model: string; usage: Usage; latencyMs: number }
  | { kind: 'error'; retryable: boolean; message: string; latencyMs: number };

/** One request to the model. Retrying is the caller's job, so every attempt gets recorded. */
export interface InvoiceExtractor {
  call(pages: string[]): Promise<CallResult>;
}
