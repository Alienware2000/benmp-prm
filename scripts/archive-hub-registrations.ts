/**
 * One-off for Decision 0050: archive today's hub registrations so hubs register
 * their members afresh.
 *
 * - Every partner with a hub (hub uploads, form additions, claimed givers) gets
 *   `archived_at` / `archived_reason`. Nothing else on the row changes: hub,
 *   church, phones, matched giving and message history stay linked.
 * - Every Monthly Summary Form is copied, with its member marks, into
 *   `audit_log` (`monthly_summary_form_archived`, full row in `before_data`) and
 *   then removed, so each church can file that month again.
 *
 * Needs migrations 0027 and 0028. Dry run (default) only counts:
 *   npx tsx --env-file=.env.local scripts/archive-hub-registrations.ts
 * Archive:
 *   npx tsx --env-file=.env.local scripts/archive-hub-registrations.ts --commit
 */
import { rest } from "../src/lib/poc/statement-import";

const commit = process.argv.includes("--commit");
const REASON = "Hub registrations restarted (Decision 0050)";

async function count(path: string): Promise<number> {
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
    method: "HEAD",
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      Prefer: "count=exact",
    },
  });
  if (!res.ok) throw new Error(`count ${path} -> ${res.status}`);
  return Number(res.headers.get("content-range")?.split("/")[1] ?? 0);
}

async function main() {
  const toArchive = await count("partners?select=id&hub_id=not.is.null&archived_at=is.null");
  const alreadyArchived = await count("partners?select=id&archived_at=not.is.null");
  const forms = await rest<Record<string, unknown>[]>("cash_submissions?select=*&order=reporting_month.asc");
  console.log(`${commit ? "ARCHIVE" : "DRY RUN"}`);
  console.log(`  hub partners to archive: ${toArchive} (already archived: ${alreadyArchived})`);
  console.log(`  Monthly Summary Forms to archive: ${forms.length}`);
  for (const f of forms) console.log(`    ${f.reporting_month} church ${f.church_id} (${f.id})`);
  if (!commit) return;

  await rest<void>("partners?hub_id=not.is.null&archived_at=is.null", {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ archived_at: new Date().toISOString(), archived_reason: REASON }),
  });
  console.info(JSON.stringify({ event: "hub_registrations_archived", partners: toArchive }));

  for (const form of forms) {
    const marks = await rest<Record<string, unknown>[]>(
      `cash_submission_members?submission_id=eq.${form.id}&select=partner_id,status`,
    );
    await rest<void>("audit_log", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        action: "monthly_summary_form_archived",
        entity_table: "cash_submissions",
        entity_id: form.id,
        before_data: { ...form, member_marks: marks },
        after_data: { reason: REASON },
      }),
    });
    // Restore anyone this form removed, then take the form out (its marks cascade).
    await rest<void>(`partners?removed_via_submission=eq.${form.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ removed_at: null, removed_via_submission: null }),
    });
    await rest<void>(`cash_submissions?id=eq.${form.id}`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
    console.info(JSON.stringify({ event: "monthly_summary_form_archived", submissionId: form.id }));
  }

  const left = await count("partners?select=id&hub_id=not.is.null&archived_at=is.null");
  console.log(`Done. Hub partners still registered: ${left}; forms left: ${(await rest<unknown[]>("cash_submissions?select=id")).length}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
