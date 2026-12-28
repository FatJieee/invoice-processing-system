import { claimNext, runExtraction, type ExtractionDeps } from './services/extraction.js';

export type Worker = { kick(): void; stop(): Promise<void> };

/** Processes waiting invoices one at a time: when kicked, and on a timer to recover lost ones. */
export function startWorker(deps: ExtractionDeps, intervalMs = 60_000): Worker {
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;

  const drain = async () => {
    do {
      again = false;
      while (!stopped) {
        const claim = await claimNext(deps.db, deps.now(), deps.appBaseUrl);
        if (!claim) break;
        try {
          await runExtraction(deps, claim);
        } catch (error) {
          // The lease will expire and the invoice will be picked up again.
          console.error(`Extraction of invoice ${claim.id} failed:`, (error as Error).name);
        }
      }
    } while (again && !stopped);
  };

  const kick = () => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = drain()
      .catch((error) => console.error('Worker stopped early:', (error as Error).name))
      .finally(() => {
        running = null;
      });
  };

  const timer = setInterval(kick, intervalMs);
  return {
    kick,
    async stop() {
      // Set first, so that only the invoice in hand is finished.
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
