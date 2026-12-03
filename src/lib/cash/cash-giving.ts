// src/lib/cash/cash-giving.ts

/**
 * The Cash Giving Form (Decision 0052): one cash total per submission in the
 * church's local currency, plus the names of the people who gave cash. Separate
 * from the Monthly Summary Form. Pure checks only; the database lives in
 * `cash-giving-db.ts`.
 */

/** Currencies a church can report cash in, as ISO codes with a label. */
export const CASH_CURRENCIES: readonly { code: string; label: string }[] = [
  { code: "GHS", label: "Ghana cedi (GHS)" },
  { code: "NGN", label: "Nigerian naira (NGN)" },
  { code: "KES", label: "Kenyan shilling (KES)" },
  { code: "UGX", label: "Ugandan shilling (UGX)" },
  { code: "TZS", label: "Tanzanian shilling (TZS)" },
  { code: "RWF", label: "Rwandan franc (RWF)" },
  { code: "ZAR", label: "South African rand (ZAR)" },
  { code: "ZMW", label: "Zambian kwacha (ZMW)" },
  { code: "MWK", label: "Malawian kwacha (MWK)" },
  { code: "BWP", label: "Botswana pula (BWP)" },
  { code: "ETB", label: "Ethiopian birr (ETB)" },
  { code: "CDF", label: "Congolese franc (CDF)" },
  { code: "XOF", label: "West African CFA franc (XOF)" },
  { code: "XAF", label: "Central African CFA franc (XAF)" },
  { code: "LRD", label: "Liberian dollar (LRD)" },
  { code: "SLE", label: "Sierra Leonean leone (SLE)" },
  { code: "GBP", label: "British pound (GBP)" },
  { code: "EUR", label: "Euro (EUR)" },
  { code: "USD", label: "US dollar (USD)" },
  { code: "CAD", label: "Canadian dollar (CAD)" },
  { code: "AUD", label: "Australian dollar (AUD)" },
];

export function isCashCurrency(code: string): boolean {
  return CASH_CURRENCIES.some((c) => c.code === code);
}

/** Most names one submission can carry. */
export const MAX_CASH_GIVERS = 1000;
const MAX_NAME_LENGTH = 120;

/** The cash total as entered: positive, at most two decimals. Returns the amount × 100. */
export function parseCashAmount(
  raw: string,
): { ok: true; minor: number } | { ok: false; error: string } {
  const value = raw.trim().replace(/[,\s]/g, "");
  if (value === "") return { ok: false, error: "Enter the total cash given this month." };
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    return { ok: false, error: "Enter the cash total as a number, e.g. 1250.50." };
  }
  const minor = Math.round(Number(value) * 100);
  if (minor <= 0) return { ok: false, error: "The cash total must be more than 0." };
  if (!Number.isSafeInteger(minor)) return { ok: false, error: "The cash total is too large." };
  return { ok: true, minor };
}

/**
 * The givers' names, one per line. Blank lines are dropped and spaces tidied; at
 * least one name is required. The same name twice is kept: two people can share
 * a name.
 */
export function parseGiverNames(
  raw: string,
): { ok: true; names: string[] } | { ok: false; error: string } {
  const names = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (names.length === 0) {
    return { ok: false, error: "List the names of the people who gave cash, one per line." };
  }
  if (names.length > MAX_CASH_GIVERS) {
    return { ok: false, error: `At most ${MAX_CASH_GIVERS} names per submission. Send the rest in another submission.` };
  }
  const long = names.find((n) => n.length > MAX_NAME_LENGTH);
  if (long) return { ok: false, error: `This name is too long: "${long.slice(0, 40)}…"` };
  return { ok: true, names };
}

/** US cents for an amount (× 100) in a currency quoted at `rate` units per US dollar. */
export function toUsdCents(amountMinor: number, rate: number): number {
  return Math.round(amountMinor / rate);
}

/** One submission, as the staff page summarises it. */
export type CashGivingEntry = {
  regionCode: string;
  regionName: string;
  hubLabel: string;
  churchName: string;
  currency: string;
  amountMinor: number;
  /** Null while the exchange rate is still to be fetched. */
  usdCents: number | null;
  names: string[];
};

export type CashGivingChurch = {
  regionCode: string;
  regionName: string;
  hubLabel: string;
  churchName: string;
  submissions: number;
  /** Local amounts (× 100) by currency, usually just one. */
  amounts: Record<string, number>;
  usdCents: number;
  usdPending: boolean;
  names: string[];
};

/**
 * A month's submissions added together per church (several submissions for the
 * same church and month add up), plus the month's totals. Churches come out
 * largest US-dollar total first.
 */
export function summariseCashGiving(entries: CashGivingEntry[]): {
  usdCents: number;
  usdPending: number;
  names: number;
  churches: CashGivingChurch[];
  byRegion: { regionCode: string; regionName: string; churches: number; usdCents: number }[];
} {
  const churches = new Map<string, CashGivingChurch>();
  for (const e of entries) {
    const key = `${e.regionCode}|${e.hubLabel}|${e.churchName}`;
    let c = churches.get(key);
    if (!c) {
      c = {
        regionCode: e.regionCode,
        regionName: e.regionName,
        hubLabel: e.hubLabel,
        churchName: e.churchName,
        submissions: 0,
        amounts: {},
        usdCents: 0,
        usdPending: false,
        names: [],
      };
      churches.set(key, c);
    }
    c.submissions += 1;
    c.amounts[e.currency] = (c.amounts[e.currency] ?? 0) + e.amountMinor;
    if (e.usdCents === null) c.usdPending = true;
    else c.usdCents += e.usdCents;
    c.names.push(...e.names);
  }
  const list = [...churches.values()].sort(
    (a, b) => b.usdCents - a.usdCents || a.churchName.localeCompare(b.churchName),
  );
  const regions = new Map<string, { regionCode: string; regionName: string; churches: number; usdCents: number }>();
  for (const c of list) {
    const r = regions.get(c.regionCode) ?? { regionCode: c.regionCode, regionName: c.regionName, churches: 0, usdCents: 0 };
    r.churches += 1;
    r.usdCents += c.usdCents;
    regions.set(c.regionCode, r);
  }
  return {
    usdCents: list.reduce((s, c) => s + c.usdCents, 0),
    usdPending: entries.filter((e) => e.usdCents === null).length,
    names: list.reduce((s, c) => s + c.names.length, 0),
    churches: list,
    byRegion: [...regions.values()].sort((a, b) => b.usdCents - a.usdCents),
  };
}
