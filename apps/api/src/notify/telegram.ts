import type { SendResult } from '../services/send-queue.js';

export type TelegramConfig = { token: string; chatId: string };

const TIMEOUT_MS = 10_000;

/**
 * The token is part of the address, and fetch errors can repeat the address,
 * so neither is ever returned or printed.
 */
export function telegramSender(config: TelegramConfig, fetchImpl: typeof fetch = fetch) {
  return async (text: string): Promise<SendResult> => {
    try {
      const response = await fetchImpl(`https://api.telegram.org/bot${config.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: config.chatId, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return { ok: true };
      const body = (await response.json().catch(() => null)) as { parameters?: { retry_after?: number } } | null;
      const retryAfterSec = body?.parameters?.retry_after;
      return { ok: false, code: `HTTP ${response.status}`, ...(retryAfterSec ? { retryAfterSec } : {}) };
    } catch (error) {
      return { ok: false, code: (error as Error).name };
    }
  };
}
