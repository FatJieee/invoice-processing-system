import type { Db } from '@ips/db';
import { sendDue, type SendResult } from '../services/send-queue.js';

/** Sends what is due on a timer. A slow run is never overlapped by the next one. */
export function startNotifier(db: Db, send: (text: string) => Promise<SendResult>, intervalMs = 15_000) {
  let running: Promise<void> | null = null;
  const tick = () => {
    running ??= sendDue(db, send, new Date())
      .catch((error) => console.error('Sending notifications failed:', (error as Error).name))
      .finally(() => {
        running = null;
      });
  };
  const timer = setInterval(tick, intervalMs);
  tick();
  return {
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
