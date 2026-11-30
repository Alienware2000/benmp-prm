# Hub registrations archived

_2026-11-30 · Decision 0050 · migration 0028_

`archived_at=is.null` added to: `getHubSummary` partner count, `listChurchMembers` (form), `loadAdminsInput` partners, `loadReconciliation` registrations, dashboard partner tiles, directory search/cohort/branch list, `/api/poc/partners/by-church`. `getHubPartners` returns `archived_at`; Your partners lists registered people only and says how many are archived. `updatePartners` clears the archive on re-upload; `unarchiveHubPartners` for people re-added on the form (`relist` from `checkNewMembers`). One-off `scripts/archive-hub-registrations.ts` (dry run by default).
