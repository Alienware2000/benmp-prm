# 0050 — Archive the hub registrations so hubs register afresh

_2026-11-30_

**Decided**: every partner a hub currently has (17,345 uploaded, plus the 34 statement givers claimed into hubs) is **archived**: `partners.archived_at` / `archived_reason` are set and nothing else on the row changes, so each name stays linked to its hub, church, phones, matched giving and message history. Archived partners are **not counted or listed as registered partners**: hub Overview and Your partners, the Monthly Summary Form's member list, the Admins counts, the dashboard reconciliation and tiles, partners-by-church, and the Messages partner directory all filter `archived_at is null`. Statement matching still links payments to them.

A hub **re-registers** someone by uploading them again (the existing re-upload edit, Decision 0024, now also clears the archive) or by adding them on the form (the public form never edits; it only clears the archive). The one Monthly Summary Form on file (RSC, October 2026, a test) is archived into `audit_log` (`monthly_summary_form_archived`, full row and marks in `before_data`) and removed so that church can file again. Migration `0028_partner_archive.sql`; the data step is `scripts/archive-hub-registrations.ts`.

**Why**: the office (2026-11-30): "we have to archive all the hub admin data that has been filled so that the hubs fill the data from scratch"; "keep the names linked to whatever attributes currently exist, but they are not to be counted among registered partners etc."

**Said no to**: moving the rows into archive tables (the office wants the names kept linked where they are) · deleting anything · letting another hub register a phone that an archived partner of a different hub still holds (still blocked; the person stays linked to their hub).
