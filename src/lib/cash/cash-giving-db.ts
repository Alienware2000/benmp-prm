// src/lib/cash/cash-giving-db.ts
import { rest } from "./db";
import { toUsdCents } from "./cash-giving";
import { usdRates } from "./fx";

/** The Cash Giving Form's tables (Decision 0052, migration 0029). */

export type CashGivingInsert = {
  region_id: string;
  hub_id: string;
  church_id: string;
  reporting_month: string;
  currency: string;
  amount_minor: number;
  fx_rate: number | null;
  fx_date: string | null;
  usd_cents: number | null;
};

/** Save one submission and its names; the report is removed again if the names fail. */
export async function insertCashGiving(report: CashGivingInsert, names: string[]): Promise<string> {
  const rows = await rest<{ id: string }[]>("cash_giving_reports?select=id", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(report),
  });
  const id = rows?.[0]?.id;
  if (!id) throw new Error("Cash giving insert returned no id.");
  try {
    for (let i = 0; i < names.length; i += 500) {
      await rest<void>("cash_giving_names", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(
          names.slice(i, i + 500).map((giver_name, j) => ({ report_id: id, row_index: i + j, giver_name })),
        ),
      });
    }
  } catch (err) {
    await rest<void>(`cash_giving_reports?id=eq.${id}`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    }).catch(() => {});
    throw err;
  }
  return id;
}

export type CashGivingReport = {
  id: string;
  regionCode: string;
  regionName: string;
  hubLabel: string;
  churchName: string;
  currency: string;
  amountMinor: number;
  usdCents: number | null;
  fxRate: number | null;
  fxDate: string | null;
  submittedAt: string;
  names: string[];
};

type ReportRow = {
  id: string;
  currency: string;
  amount_minor: number;
  usd_cents: number | null;
  fx_rate: number | null;
  fx_date: string | null;
  submitted_at: string;
  regions: { code: string; name: string } | null;
  hubs: { name: string; hub_number: number | null } | null;
  hub_churches: { name: string } | null;
  cash_giving_names: { giver_name: string; row_index: number }[];
};

/**
 * Every submission for a month (`YYYY-MM-01`), oldest first, with names in the
 * order given. Any submission saved while the rate service was down is
 * converted now and the dollar figure stored.
 */
export async function listCashGiving(month: string): Promise<CashGivingReport[]> {
  const rows = await rest<ReportRow[]>(
    `cash_giving_reports?reporting_month=eq.${month}` +
      "&select=id,currency,amount_minor,usd_cents,fx_rate,fx_date,submitted_at," +
      "regions(code,name),hubs(name,hub_number),hub_churches(name),cash_giving_names(giver_name,row_index)" +
      "&order=submitted_at.asc,id.asc&cash_giving_names.order=row_index.asc",
  );
  await fillMissingUsd(rows);
  return rows.map((r) => ({
    id: r.id,
    regionCode: r.regions?.code ?? "",
    regionName: r.regions?.name ?? "",
    hubLabel: r.hubs ? (r.hubs.hub_number ? `Hub ${r.hubs.hub_number} - ${r.hubs.name}` : r.hubs.name) : "",
    churchName: r.hub_churches?.name ?? "",
    currency: r.currency,
    amountMinor: Number(r.amount_minor),
    usdCents: r.usd_cents === null ? null : Number(r.usd_cents),
    fxRate: r.fx_rate === null ? null : Number(r.fx_rate),
    fxDate: r.fx_date,
    submittedAt: r.submitted_at,
    names: r.cash_giving_names.map((n) => n.giver_name),
  }));
}

async function fillMissingUsd(rows: ReportRow[]): Promise<void> {
  const missing = rows.filter((r) => r.usd_cents === null);
  if (missing.length === 0) return;
  const fx = await usdRates();
  if (!fx) return;
  for (const r of missing) {
    const rate = fx.rates[r.currency];
    if (!rate) continue;
    r.fx_rate = rate;
    r.fx_date = fx.date;
    r.usd_cents = toUsdCents(Number(r.amount_minor), rate);
    await rest<void>(`cash_giving_reports?id=eq.${r.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ fx_rate: r.fx_rate, fx_date: r.fx_date, usd_cents: r.usd_cents }),
    });
  }
}

/** The months that have any cash giving, newest first, as `YYYY-MM`. */
export async function listCashGivingMonths(): Promise<string[]> {
  const rows = await rest<{ reporting_month: string }[]>(
    "cash_giving_reports?select=reporting_month&order=reporting_month.desc",
  );
  return [...new Set(rows.map((r) => r.reporting_month.slice(0, 7)))];
}
