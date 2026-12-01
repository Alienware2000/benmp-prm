# 0051 — Remove the Calls feature

_2026-12-01_

**Decided**: the staff workspace no longer suggests whom to call. Removed: the Calls page (`/poc/calls`) and its nav tab, the dashboard's "Call partners" action, the Messages "Monthly call shortlist" audience, and `src/lib/poc/calls.ts`. The giver groups on the dashboard (top, repeat, ordinary) stay; their two thresholds moved into `giver-insights.ts`.

Also fixed in the same change: on Upload (`/poc/giving/upload`) both Upload and Giving were underlined in the nav. Only the most specific matching tab is now active.

**Why**: the office (2026-12-01): "let us remove the feature altogether that we have the call the partners".

**Said no to**: removing Upload. Statement upload is how MoMo, bank and Paystack giving gets in (Decision 0046); only its double-underlined tab was the bug.
