// src/app/cash/giving/cash-giving-form.tsx
"use client";

import { useEffect, useState } from "react";
import { CASH_CURRENCIES } from "@/lib/cash/cash-giving";

type Region = { code: string; name: string; momo_required: boolean };
type Hub = { id: string; label: string };
type Church = { id: string; name: string };

const countNames = (raw: string) => raw.split(/\r?\n/).filter((l) => l.trim()).length;

/** The Cash Giving Form (Decision 0052): one cash total plus the givers' names. */
export function CashGivingForm() {
  const [regions, setRegions] = useState<Region[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [churches, setChurches] = useState<Church[]>([]);
  const [regionCode, setRegionCode] = useState("");
  const [hubId, setHubId] = useState("");
  const [churchId, setChurchId] = useState("");
  const [reportingMonth, setReportingMonth] = useState(new Date().toISOString().slice(0, 7));
  const [currency, setCurrency] = useState("");
  const [amount, setAmount] = useState("");
  const [names, setNames] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    fetch("/api/cash/regions")
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) setRegions(d.regions);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!regionCode) return;
    fetch(`/api/cash/hubs?regionCode=${encodeURIComponent(regionCode)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) setHubs(d.hubs);
      })
      .catch(() => {});
  }, [regionCode]);

  useEffect(() => {
    if (!hubId) return;
    fetch(`/api/cash/churches?hubId=${encodeURIComponent(hubId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) setChurches(d.churches);
      })
      .catch(() => {});
  }, [hubId]);

  const handleRegionChange = (code: string) => {
    setRegionCode(code);
    setHubs([]);
    setHubId("");
    setChurches([]);
    setChurchId("");
    // Ghana regions report in cedis; elsewhere the church chooses.
    if (regions.find((r) => r.code === code)?.momo_required) setCurrency("GHS");
  };

  const handleHubChange = (id: string) => {
    setHubId(id);
    setChurches([]);
    setChurchId("");
  };

  const nameCount = countNames(names);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch("/api/cash/giving", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regionCode, hubId, churchId, reportingMonth, currency, amount, names }),
      });
      const data = await res.json();
      if (data.ok) {
        setResult({
          ok: true,
          message: `Cash giving received: ${currency} ${amount} from ${data.givers} ${data.givers === 1 ? "person" : "people"}. Reference: ${data.reportId}`,
        });
        setAmount("");
        setNames("");
      } else {
        setResult({ ok: false, message: data.error ?? "Submission failed." });
      }
    } catch {
      setResult({ ok: false, message: "Network error. Please try again." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Church Selection</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select
            value={regionCode}
            onChange={(e) => handleRegionChange(e.target.value)}
            required
            className="rounded border border-border bg-input px-3 py-2 text-sm"
          >
            <option value="">Select region…</option>
            {regions.map((r) => (
              <option key={r.code} value={r.code}>{r.name}</option>
            ))}
          </select>
          <select
            value={hubId}
            onChange={(e) => handleHubChange(e.target.value)}
            required
            disabled={!regionCode}
            className="rounded border border-border bg-input px-3 py-2 text-sm disabled:opacity-50"
          >
            <option value="">Select one…</option>
            {hubs.map((h) => (
              <option key={h.id} value={h.id}>{h.label}</option>
            ))}
          </select>
          <select
            value={churchId}
            onChange={(e) => setChurchId(e.target.value)}
            required
            disabled={!hubId}
            className="rounded border border-border bg-input px-3 py-2 text-sm disabled:opacity-50"
          >
            <option value="">Select church…</option>
            {churches.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <label className="block max-w-xs">
          <span className="text-xs text-muted-foreground">Month the cash was given</span>
          <input
            type="month"
            value={reportingMonth}
            onChange={(e) => setReportingMonth(e.target.value)}
            required
            className="mt-1 block rounded border border-border bg-input px-3 py-2 text-sm"
          />
        </label>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Cash Given</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs text-muted-foreground">Currency</span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              required
              className="mt-1 w-full rounded border border-border bg-input px-3 py-2 text-sm"
            >
              <option value="">Select currency…</option>
              {CASH_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs text-muted-foreground">Total cash given{currency ? ` (${currency})` : ""}</span>
            <input
              type="number"
              min={0.01}
              step="0.01"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full rounded border border-border bg-input px-3 py-2 text-sm"
            />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          Enter the amount in your own currency. The office converts it to US dollars.
        </p>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">Who Gave in Cash</h2>
          {nameCount > 0 && (
            <span className="text-sm tabular-nums text-muted-foreground">
              {nameCount} {nameCount === 1 ? "name" : "names"}
            </span>
          )}
        </div>
        <label className="block">
          <span className="text-xs text-muted-foreground">One name per line</span>
          <textarea
            value={names}
            onChange={(e) => setNames(e.target.value)}
            required
            rows={10}
            placeholder={"Ama Mensah\nKwame Boateng\n…"}
            className="mt-1 w-full rounded border border-border bg-input px-3 py-2 text-sm"
          />
        </label>
      </section>

      {result && (
        <div
          className={
            result.ok
              ? "rounded bg-green-100 p-3 text-sm text-green-800"
              : "rounded bg-red-100 p-3 text-sm text-red-800"
          }
        >
          {result.message}
        </div>
      )}

      <button
        type="submit"
        disabled={submitting || !churchId || nameCount === 0}
        className="rounded bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
      >
        {submitting ? "Submitting…" : "Submit Cash Giving"}
      </button>
    </form>
  );
}
