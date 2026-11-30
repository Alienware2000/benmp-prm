/**
 * DB-backed reconciliation for the POC (POC-5).
 *
 * Reads the Qodesh registrations + payments from Supabase and runs the tested
 * reconcile() over them. Server-only (uses the service_role key). The row->domain
 * mapping is pure and unit-tested with an injected fetcher; the default fetcher hits
 * PostgREST.
 */

import { pageAll } from "./paging";
import {
  reconcile,
  type ReconciliationResult,
  type RegistrationRow,
  type PaymentRow,
} from "../reconcile";

export type DbRegistration = {
  id: string;
  full_name: string;
  phone_raw: string | null;
  phone_e164: string | null;
  // Partners table columns used when reading from partners instead of registrations.
  whatsapp_number?: string | null;
  momo_phone_number?: string | null;
};

export type DbPayment = {
  reference: string;
  payer_name: string | null;
  payer_phone_e164: string | null;
  amount_minor: number | string;
  currency: string | null;
  paid_at: string | null;
  status: string | null;
  raw_row?: Record<string, unknown> | null;
  /** `raw_row->>matched_partner_id`, selected on its own to keep the read small. */
  matched_partner_id?: string | null;
};

export function mapRegistrations(rows: DbRegistration[]): RegistrationRow[] {
  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    phone: r.phone_e164 ?? r.phone_raw,
  }));
}
export function mapPayments(rows: DbPayment[]): PaymentRow[] {
  return rows.map((p) => ({
    reference: p.reference,
    payerName: p.payer_name,
    payerPhone: p.payer_phone_e164,
    ...(typeof p.matched_partner_id === "string"
      ? { matchedPartnerId: p.matched_partner_id }
      : typeof p.raw_row?.matched_partner_id === "string"
        ? { matchedPartnerId: p.raw_row.matched_partner_id }
        : {}),
    amountMinor: Number(p.amount_minor),
    currency: p.currency ?? "GHS",
    paidAt: p.paid_at ?? "",
  }));
}

export type Fetcher = <T>(pathAndQuery: string) => Promise<T[]>;

/**
 * Memoize a zero-argument async function for `ttlMs`. For a full-table read that only
 * changes on import/edit (branch list, phone->branch map) but was being recomputed on
 * every page load — the fix for the post-region-import slowdown (Decision 0010): those
 * reads paginate the whole `partners` table (27 round-trips at 26k rows) on every visit.
 * Concurrent calls within a miss share one in-flight fetch rather than stampeding.
 */
export function memoWithTtl<T>(
  fn: () => Promise<T>,
  ttlMs: number,
): () => Promise<T> {
  let cached: { at: number; value: T } | null = null;
  let pending: Promise<T> | null = null;
  return async () => {
    if (cached && Date.now() - cached.at < ttlMs) return cached.value;
    if (!pending) {
      pending = fn().finally(() => {
        pending = null;
      });
    }
    const value = await pending;
    cached = { at: Date.now(), value };
    return value;
  };
}

export function supabaseRestFetcher(): Fetcher {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new Error(
      "Supabase env not set (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)",
    );
  return async <T>(pathAndQuery: string): Promise<T[]> => {
    const r = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    if (!r.ok)
      throw new Error(
        `Supabase ${pathAndQuery}: ${r.status} ${await r.text()}`,
      );
    return (await r.json()) as T[];
  };
}

/**
 * Paginated fetch — Supabase/PostgREST caps results at its max_rows setting
 * (often 1000) even when you request limit=50000. This helper pages through
 * all rows using offset/limit.
 */
export async function fetchAll<T>(fetcher: Fetcher, baseQuery: string): Promise<T[]> {
  return pageAll((offset, limit) =>
    fetcher<T>(`${baseQuery}&limit=${limit}&offset=${offset}`),
  );
}

export type DbOptOut = { phone_e164: string | null };

/** Row shape for the sent_messages audit table (supabase/poc/schema.sql). */
export type SentMessageRow = {
  partner_ref: string;
  kind: string;
  to_phone: string | null;
  body: string;
  status: string;
  reason: string | null;
  provider_message_id: string | null;
};

/**
 * Zip the planned messages with their send outcomes into audit rows.
 * sendPlanned emits exactly one outcome per planned message, in order.
 */
export function toSentMessageRows(
  messages: Array<{
    partnerRef: string;
    kind: string;
    to: string | null;
    body: string;
  }>,
  outcomes: Array<{
    status: string;
    reason?: string;
    providerMessageId?: string;
  }>,
): SentMessageRow[] {
  return messages.map((m, i) => ({
    partner_ref: m.partnerRef,
    kind: m.kind,
    to_phone: m.to,
    body: m.body,
    status: outcomes[i]?.status ?? "unknown",
    reason: outcomes[i]?.reason ?? null,
    provider_message_id: outcomes[i]?.providerMessageId ?? null,
  }));
}

export type Inserter = (table: string, rows: unknown[]) => Promise<void>;

export function supabaseRestInserter(): Inserter {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new Error(
      "Supabase env not set (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)",
    );
  return async (table, rows) => {
    for (let i = 0; i < rows.length; i += 500) {
      const r = await fetch(`${url}/rest/v1/${table}`, {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(rows.slice(i, i + 500)),
      });
      if (!r.ok)
        throw new Error(
          `Supabase insert ${table}: ${r.status} ${await r.text()}`,
        );
    }
  };
}

/**
 * Persist send outcomes to the sent_messages audit table. Never throws — an audit
 * failure must not turn a successful send into an error response; it is reported
 * back as false and logged for follow-up.
 */
export async function recordSentMessages(
  rows: SentMessageRow[],
  inserter?: Inserter,
): Promise<boolean> {
  if (rows.length === 0) return true;
  try {
    await (inserter ?? supabaseRestInserter())("sent_messages", rows);
    return true;
  } catch (err) {
    console.error(
      JSON.stringify({
        evt: "poc_audit_write_failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return false;
  }
}

/**
 * E.164 phones that must never be messaged — the consent gate before any send.
 *
 * Paged rather than capped: a single `limit=` would silently drop opt-outs past the
 * cap and message people who asked not to be. PostgREST truncates at 1,000 rows, so
 * the loop is what makes the gate complete.
 */
export async function loadOptOuts(
  fetcher: Fetcher = supabaseRestFetcher(),
): Promise<Set<string>> {
  const PAGE = 1000;
  const phones = new Set<string>();
  for (let offset = 0; ; offset += PAGE) {
    const rows = await fetcher<DbOptOut>(
      `opt_outs?select=phone_e164&order=phone_e164.asc&limit=${PAGE}&offset=${offset}`,
    );
    for (const row of rows) if (row.phone_e164) phones.add(row.phone_e164);
    if (rows.length < PAGE) break;
  }
  return phones;
}

export type SentMessageLookup = {
  body: string;
  status: string;
  reason: string | null;
  providerMessageId: string | null;
};

type DbSentMessageLookup = {
  body: string | null;
  status: string | null;
  reason: string | null;
  provider_message_id: string | null;
};

type DbAcceptedSentMessage = {
  to_phone: string | null;
  body: string | null;
};

/** Stable identity for one generated message at one recorded giving total. */
export function sentMessageKey(recipient: string, body: string): string {
  return `${recipient}\u0000${body}`;
}

/**
 * Previously accepted messages, used to keep a repeated batch action idempotent.
 *
 * The generated body includes the giver's current recorded total. A new gift changes
 * that body, which makes the next acknowledgement eligible without requiring staff to
 * clear old audit records.
 */
export async function loadAcceptedSentMessageKeys(
  kind: string,
  fetcher: Fetcher = supabaseRestFetcher(),
): Promise<Set<string>> {
  const rows = await fetcher<DbAcceptedSentMessage>(
    `sent_messages?select=to_phone,body&kind=eq.${encodeURIComponent(kind)}&status=in.(queued,sent)&limit=5000`,
  );
  return new Set(
    rows
      .filter(
        (row): row is { to_phone: string; body: string } =>
          Boolean(row.to_phone) && Boolean(row.body),
      )
      .map((row) => sentMessageKey(row.to_phone, row.body)),
  );
}

/** Find a prior accepted attempt so retrying the same test cannot send twice. */
export async function findSentMessageByPartnerRef(
  partnerRef: string,
  fetcher: Fetcher = supabaseRestFetcher(),
): Promise<SentMessageLookup | null> {
  const rows = await fetcher<DbSentMessageLookup>(
    `sent_messages?select=body,status,reason,provider_message_id&partner_ref=eq.${encodeURIComponent(partnerRef)}&order=created_at.desc&limit=1`,
  );
  const row = rows[0];
  if (!row) return null;
  return {
    body: row.body ?? "",
    status: row.status ?? "unknown",
    reason: row.reason,
    providerMessageId: row.provider_message_id,
  };
}

export async function loadReconciliation(
  fetcher: Fetcher = supabaseRestFetcher(),
): Promise<ReconciliationResult> {
  // Hub admins ingest partners into the partners table. Payment imports persist
  // matched_partner_id in raw_row; load it so reconciliation can use that durable
  // link before falling back to phone matching for legacy rows.
  const [partners, pays] = await Promise.all([
    fetchAll<DbRegistration>(
      fetcher,
      // Registered partners only (archived ones, Decision 0050, are not).
      "partners?select=id,full_name,whatsapp_number,momo_phone_number&archived_at=is.null&order=id.asc",
    ).then((rows) =>
      rows.map((r) => ({
        id: r.id,
        full_name: r.full_name,
        phone_raw: r.momo_phone_number ?? null,
        phone_e164: r.whatsapp_number ?? r.momo_phone_number ?? null,
      })),
    ),
    fetchAll<DbPayment>(
      fetcher,
      "payments?select=reference,payer_name,payer_phone_e164,amount_minor,currency,paid_at,status,matched_partner_id:raw_row->>matched_partner_id&status=eq.Successful&order=paid_at.desc,id.asc",
    ),
  ]);
  return reconcile(mapRegistrations(partners), mapPayments(pays));
}
