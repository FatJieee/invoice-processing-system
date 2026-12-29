import { expect, test, vi } from 'vitest';
import type { CallResult } from './extractor.js';
import { readInvoice } from './read.js';

const usage = { cacheHit: 0, cacheMiss: 10, output: 10 };
const answer = (content: string, finishReason = 'stop'): CallResult =>
  ({ kind: 'content', content, finishReason, model: 'm', usage, latencyMs: 1 });
const good = answer(JSON.stringify({ lines: [], isInvoice: true, containsMultipleInvoices: false }));
const down = (retryable = true): CallResult => ({ kind: 'error', retryable, message: 'HTTP 503', latencyMs: 1 });

/** Answers in order, repeating the last one. */
function run(results: CallResult[], beforeCall = async () => true) {
  let next = 0;
  const hooks = { sleep: vi.fn(async () => {}), beforeCall, onCall: vi.fn(async () => {}) };
  const extractor = { call: async () => results[Math.min(next++, results.length - 1)]! };
  return { hooks, result: readInvoice(extractor, ['text'], hooks) };
}

test('a good answer is returned and recorded', async () => {
  const { hooks, result } = run([good]);
  expect(await result).toMatchObject({ ok: true, parsed: { isInvoice: true, multiple: false } });
  expect(hooks.onCall.mock.calls).toEqual([[good, 'ok']]);
});

test('a server that stays down is tried four times with growing pauses', async () => {
  const { hooks, result } = run([down()]);
  expect(await result).toEqual({ ok: false, reason: 'llm_unavailable' });
  expect(hooks.sleep.mock.calls).toEqual([[1000], [4000], [16000]]);
  expect(hooks.onCall).toHaveBeenCalledTimes(4);
});

test('a refusal that will not change is not retried', async () => {
  const { hooks, result } = run([down(false)]);
  expect(await result).toEqual({ ok: false, reason: 'llm_rejected' });
  expect(hooks.onCall.mock.calls).toEqual([[down(false), 'transport_error']]);
});

test('an unreadable or cut-short answer is asked for once more', async () => {
  const cut = answer('{}', 'length');
  const { hooks, result } = run([answer('nonsense'), cut]);
  expect(await result).toEqual({ ok: false, reason: 'invalid_output' });
  expect(hooks.onCall.mock.calls).toEqual([[answer('nonsense'), 'invalid_output'], [cut, 'invalid_output']]);
});

test('stops before calling when the caller no longer wants the answer', async () => {
  const { hooks, result } = run([good], async () => false);
  expect(await result).toEqual({ ok: false, reason: 'abandoned' });
  expect(hooks.onCall).not.toHaveBeenCalled();
});
