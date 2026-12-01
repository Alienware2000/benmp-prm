# 0052 — A separate Cash Giving Form

_2026-12-01_

**Decided**: churches report cash on their own form, **`/cash/giving`**, separate from the Monthly Summary Form (`/cash`). Each submission is the church, the month, **one cash total in the local currency** and the **names** of the people who gave in cash (one per line; no per-person amounts, no phone numbers). Submitting again for the same church and month **adds to** that month, so a church can send cash as it comes in. The amount is converted to **US dollars** for display at the day's open.er-api.com rate (rate and date stored with the row); if the rate service is down the row is saved and converted when staff next open the page.

Staff see it at **`/poc/cash/giving`** (Admins sidebar: "Cash Giving Form" and "Cash giving"): the month's dollar total, churches and people, by quadrant, then each church with its local amount, dollars and the list of names. Tables `cash_giving_reports` and `cash_giving_names` (migration 0029).

**Why**: the office (2026-12-01): "we should have a cash giving form, separate from the monthly report form, which has the cash amount, and the names of the people who gave in cash for each month for each church". Chosen in the same conversation: one total plus names, local currency converted to dollars, names only, and repeat submissions add together.

**Said no to**: adding cash to the Monthly Summary Form's "Amount given" or the Admins totals (the form's USD figure is already the church's whole BENMP giving, so adding cash would count it twice) · matching the names to partners or to the giver contacts (the systems stay separate, Decision 0044) · asking churches to convert to dollars themselves.
