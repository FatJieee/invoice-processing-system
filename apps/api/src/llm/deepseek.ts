import OpenAI from 'openai';
import type { LlmConfig } from '../config.js';
import type { CallResult, InvoiceExtractor } from './extractor.js';
import { SYSTEM_PROMPT, userMessage } from './prompt.js';

const MAX_OUTPUT_TOKENS = 8000;
const RETRYABLE_STATUS = (status: number) => status === 408 || status === 409 || status === 429 || status >= 500;

type CacheUsage = { prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number };

export function deepseekExtractor(config: LlmConfig): InvoiceExtractor {
  const client = new OpenAI({ baseURL: config.baseUrl, apiKey: config.apiKey, maxRetries: 0, timeout: 60_000 });

  return {
    async call(pages): Promise<CallResult> {
      const startedAt = Date.now();
      const elapsed = () => Date.now() - startedAt;
      try {
        const completion = await client.chat.completions.create({
          model: config.model,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userMessage(pages) },
          ],
          response_format: { type: 'json_object' },
          max_tokens: MAX_OUTPUT_TOKENS,
          // DeepSeek's own field; thinking is on unless switched off.
          ...({ thinking: { type: 'disabled' } } as object),
        });
        const choice = completion.choices[0];
        const usage = completion.usage as (typeof completion.usage & CacheUsage) | undefined;
        const cacheHit = usage?.prompt_cache_hit_tokens ?? 0;
        return {
          kind: 'content',
          content: choice?.message.content ?? '',
          finishReason: choice?.finish_reason ?? 'unknown',
          model: completion.model,
          usage: {
            cacheHit,
            cacheMiss: usage?.prompt_cache_miss_tokens ?? (usage?.prompt_tokens ?? 0) - cacheHit,
            output: usage?.completion_tokens ?? 0,
          },
          latencyMs: elapsed(),
        };
      } catch (error) {
        // Only the status is kept: an error body can echo invoice text.
        const status = error instanceof OpenAI.APIError ? (error.status as number | undefined) : undefined;
        return {
          kind: 'error',
          retryable: status === undefined || RETRYABLE_STATUS(status),
          message: status === undefined ? (error as Error).name : `HTTP ${status}`,
          latencyMs: elapsed(),
        };
      }
    },
  };
}
