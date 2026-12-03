import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { summariseCashGiving } from "@/lib/cash/cash-giving";
import { listCashGiving, listCashGivingMonths } from "@/lib/cash/cash-giving-db";
import { resolveMonth } from "@/lib/poc/admins-overview";
import { MonthPicker, monthLabel, usd } from "../../admins/ui";

export const dynamic = "force-dynamic";

const local = (currency: string, minor: number) =>
  `${currency} ${(minor / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/**
 * Cash giving by church for a month (Decision 0052): what each church reported on
 * the Cash Giving Form, added together, in its own currency and in US dollars, with
 * the names of the people who gave. Separate from the Monthly Summary Form.
 */
export default async function CashGivingPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const query = await searchParams;
  const months = await listCashGivingMonths();
  const month = query.month ? resolveMonth(query.month) : (months[0] ?? resolveMonth(undefined));
  const summary = summariseCashGiving(await listCashGiving(`${month}-01`));

  return (
    <div className="min-h-screen bg-background px-4 py-8 pb-28 lg:pb-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Cash giving</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Cash each church reported on the Cash Giving Form for {monthLabel(month)}, converted to US
              dollars.{" "}
              <a href="/cash/giving" target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-brand underline">
                Open the form <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </p>
          </div>
          <MonthPicker month={month} action="/poc/cash/giving" />
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Big label="Cash given (USD)" value={usd(summary.usdCents)} />
          <Big label="Churches reporting" value={summary.churches.length.toLocaleString("en-US")} />
          <Big label="People who gave cash" value={summary.names.toLocaleString("en-US")} />
        </div>
        {summary.usdPending > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {summary.usdPending} submission{summary.usdPending === 1 ? " is" : "s are"} waiting for an exchange rate and
            not yet in the dollar total; reload shortly.
          </p>
        )}

        {summary.churches.length === 0 ? (
          <p className="mt-8 rounded-lg border border-border bg-surface p-6 text-sm text-muted-foreground">
            No cash giving reported for {monthLabel(month)}.
            {months.length > 0 && (
              <>
                {" "}Months with cash giving:{" "}
                {months.slice(0, 6).map((m, i) => (
                  <span key={m}>
                    {i > 0 && ", "}
                    <Link href={`/poc/cash/giving?month=${m}`} className="text-brand underline">
                      {monthLabel(m)}
                    </Link>
                  </span>
                ))}
                .
              </>
            )}
          </p>
        ) : (
          <>
            <section className="mt-8">
              <h2 className="text-base font-bold text-foreground">By quadrant</h2>
              <div className="mt-2 overflow-x-auto rounded-lg border border-border bg-surface">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Quadrant</th>
                      <th className="px-3 py-2 text-right">Churches</th>
                      <th className="px-3 py-2 text-right">Cash (USD)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {summary.byRegion.map((r) => (
                      <tr key={r.regionCode}>
                        <td className="px-3 py-2">{r.regionName}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.churches}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">{usd(r.usdCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mt-8">
              <h2 className="text-base font-bold text-foreground">By church</h2>
              <ul className="mt-2 divide-y divide-border rounded-lg border border-border bg-surface">
                {summary.churches.map((c) => (
                  <li key={`${c.regionCode}|${c.hubLabel}|${c.churchName}`} className="px-3 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{c.churchName}</p>
                        <p className="text-xs text-muted-foreground">
                          {c.regionName} · {c.hubLabel}
                          {c.submissions > 1 ? ` · ${c.submissions} submissions` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums text-foreground">
                          {usd(c.usdCents)}
                          {c.usdPending ? " + pending" : ""}
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {Object.entries(c.amounts)
                            .map(([cur, minor]) => local(cur, minor))
                            .join(" + ")}
                        </p>
                      </div>
                    </div>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs font-semibold text-brand">
                        {c.names.length} {c.names.length === 1 ? "person" : "people"} gave in cash
                      </summary>
                      <ol className="mt-1 columns-1 gap-6 text-sm text-foreground sm:columns-2 lg:columns-3">
                        {c.names.map((n, i) => (
                          <li key={i} className="break-inside-avoid py-0.5">{n}</li>
                        ))}
                      </ol>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{value}</p>
    </div>
  );
}
