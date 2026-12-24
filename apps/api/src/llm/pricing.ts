export type Usage = { cacheHit: number; cacheMiss: number; output: number };

/** Peak prices in micro-USD per million tokens. Off-peak is half. */
const PRICES: Record<string, Usage> = {
  'deepseek-flash': { cacheHit: 6_000, cacheMiss: 300_000, output: 1_200_000 },
  'deepseek-v4-pro': { cacheHit: 44_000, cacheMiss: 1_320_000, output: 3_960_000 },
};

export const hasPrice = (model: string): boolean => Object.hasOwn(PRICES, model);

/** Weekdays 01:00–04:00 and 06:00–10:00 UTC. Chinese holidays are not tracked, so cost can only be overstated. */
function isPeak(at: Date): boolean {
  const day = at.getUTCDay();
  const hour = at.getUTCHours();
  return day >= 1 && day <= 5 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
}

export function costMicroUsd(model: string, usage: Usage, at: Date): number {
  const price = PRICES[model];
  if (!price) throw new Error(`No price for model ${model}`);
  const perMillion =
    usage.cacheHit * price.cacheHit + usage.cacheMiss * price.cacheMiss + usage.output * price.output;
  return Math.ceil(perMillion / (isPeak(at) ? 1_000_000 : 2_000_000));
}
