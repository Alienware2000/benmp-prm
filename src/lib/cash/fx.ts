// src/lib/cash/fx.ts
import { memoWithTtl } from "../poc/db";

/**
 * Exchange rates for the Cash Giving Form (Decision 0052): units of each currency
 * per US dollar, from open.er-api.com (free, no key, updated daily). Held in
 * server memory for six hours.
 */
export type UsdRates = { date: string; rates: Record<string, number> };

async function fetchUsdRates(): Promise<UsdRates> {
  const res = await fetch("https://open.er-api.com/v6/latest/USD", { cache: "no-store" });
  if (!res.ok) throw new Error(`exchange rates -> ${res.status}`);
  const body = (await res.json()) as {
    result?: string;
    time_last_update_unix?: number;
    rates?: Record<string, number>;
  };
  if (body.result !== "success" || !body.rates) throw new Error("exchange rates: bad response");
  const date = new Date((body.time_last_update_unix ?? Date.now() / 1000) * 1000)
    .toISOString()
    .slice(0, 10);
  return { date, rates: body.rates };
}

const cachedRates = memoWithTtl(fetchUsdRates, 6 * 60 * 60 * 1000);

/** Today's rates, or null when the rate service cannot be reached. */
export async function usdRates(): Promise<UsdRates | null> {
  try {
    return await cachedRates();
  } catch (err) {
    console.error(JSON.stringify({ event: "fx_rates_failed", error: String(err) }));
    return null;
  }
}
