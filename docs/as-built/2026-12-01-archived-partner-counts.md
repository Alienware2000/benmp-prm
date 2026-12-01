# Archived partners left out of the remaining counts

Decision 0050 archived 17,379 hub registrations (run 2026-12-01). Four partner reads still
counted them: the staff home page's partner total and recent list
(`src/lib/data/dashboard-partners.ts`), and the giving executive-summary and by-church
APIs. All four now filter `archived_at=is.null`, like every other registered-partner read.

Statement matching (`statement-import.ts`) and person lookups by id or phone keep reading
archived partners on purpose: person-to-person giving tracking still knows who they are.

Production still showed the old total after that fix: the dashboard tiles and the
directory count sat in the Next.js data cache, which survives deploys, and the stale
entry did not refresh. Both now use `memoWithTtl` (server memory, emptied on every
deploy), like the reconciliation.
