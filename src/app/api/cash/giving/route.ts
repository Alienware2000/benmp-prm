// src/app/api/cash/giving/route.ts
import { NextRequest, NextResponse } from "next/server";
import { listAllRegions, validateChain } from "@/lib/cash/db";
import { insertCashGiving } from "@/lib/cash/cash-giving-db";
import { isCashCurrency, parseCashAmount, parseGiverNames, toUsdCents } from "@/lib/cash/cash-giving";
import { usdRates } from "@/lib/cash/fx";
import { parseReportingMonth } from "@/lib/cash/validation";
import { checkRateLimit, type RateLimitMap } from "@/lib/cash/rate-limit";

export const dynamic = "force-dynamic";

const rateLimitMap: RateLimitMap = new Map();
const MAX_SUBMISSIONS = 10;
const WINDOW_MS = 15 * 60 * 1000;

/**
 * The Cash Giving Form (Decision 0052). JSON: `regionCode`, `hubId`, `churchId`,
 * `reportingMonth` (YYYY-MM), `currency` (ISO code), `amount` (the cash total as
 * entered) and `names` (one per line). Each submission is extra cash for that
 * church and month; nothing is replaced. The amount is converted to US dollars at
 * today's rate when the rate service answers, otherwise later on the staff page.
 */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!checkRateLimit(rateLimitMap, ip, MAX_SUBMISSIONS, WINDOW_MS)) {
    return NextResponse.json(
      { ok: false, error: "Too many submissions. Please try again later." },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid form submission." }, { status: 400 });
  }
  const field = (name: string) => (typeof body[name] === "string" ? (body[name] as string).trim() : "");
  const regionCode = field("regionCode");
  const hubId = field("hubId");
  const churchId = field("churchId");
  const currency = field("currency").toUpperCase();

  const reportingMonth = parseReportingMonth(field("reportingMonth"));
  if (!reportingMonth) {
    return NextResponse.json({ ok: false, error: "Invalid or future month." }, { status: 400 });
  }
  if (!isCashCurrency(currency)) {
    return NextResponse.json({ ok: false, error: "Choose the currency the cash was given in." }, { status: 400 });
  }
  const amount = parseCashAmount(field("amount"));
  if (!amount.ok) return NextResponse.json({ ok: false, error: amount.error }, { status: 400 });
  const names = parseGiverNames(typeof body.names === "string" ? body.names : "");
  if (!names.ok) return NextResponse.json({ ok: false, error: names.error }, { status: 400 });

  if (!(await validateChain(regionCode, hubId, churchId).catch(() => false))) {
    return NextResponse.json(
      { ok: false, error: "The selected region, hub, or church is not valid." },
      { status: 400 },
    );
  }
  const region = (await listAllRegions()).find((r) => r.code === regionCode);
  if (!region) return NextResponse.json({ ok: false, error: "Region not found." }, { status: 400 });

  const fx = await usdRates();
  const rate = fx?.rates[currency] ?? null;

  try {
    const id = await insertCashGiving(
      {
        region_id: region.id,
        hub_id: hubId,
        church_id: churchId,
        reporting_month: reportingMonth,
        currency,
        amount_minor: amount.minor,
        fx_rate: rate,
        fx_date: rate ? fx!.date : null,
        usd_cents: rate ? toUsdCents(amount.minor, rate) : null,
      },
      names.names,
    );
    console.log(
      JSON.stringify({
        event: "cash_giving_submitted",
        source: "cash_giving_form",
        reportId: id,
        churchId,
        month: reportingMonth,
        currency,
        amountMinor: amount.minor,
        givers: names.names.length,
        status: rate ? "converted" : "rate_pending",
      }),
    );
    return NextResponse.json({ ok: true, reportId: id, givers: names.names.length });
  } catch (err) {
    console.error("[cash-giving] insert failed", err);
    return NextResponse.json({ ok: false, error: "Could not save. Please try again." }, { status: 500 });
  }
}
