# Database Schema

> Human-readable schema contract for BENMP PRM. Implemented schema lives in `supabase/migrations/`; if this document and migrations disagree, migrations win until both are deliberately updated in the same change.

## 1. Status

Current implemented draft:

- `supabase/migrations/0001_initial_schema.sql`

Required next migration from the delivery plan:

- `supabase/migrations/0002_foundation_config.sql`
- `supabase/migrations/0005_hub_platform.sql` (Ghana hub platform)
- `supabase/migrations/0006_partner_momo_phone.sql` (rename `mobile_number` to `momo_phone_number`; add `hub_ingest_rows.whatsapp_phone_e164`)
- `supabase/migrations/0010_regions.sql` (regions above hubs — Decision 0020)

This project uses Supabase Postgres first, but the data model should remain ordinary Postgres. Business logic should stay behind `PrmRepository`, messaging adapters, and AI tools so Neon, Aurora Postgres, or Cloud SQL remain possible exits later. There is no payment adapter — money enters only through CSV import (Decision 0007).

> **Decision 0006 (just Supabase, no ORM).** Data access is the Supabase client (`@supabase/supabase-js` + `@supabase/ssr`); schema is hand-written SQL under `supabase/migrations/` (authoritative — if this doc and migrations disagree, migrations win). Types come from `supabase gen types typescript`. **RLS is the authorization gate** (per-role policies), enforced because the client queries under the user's JWT. Money: original amounts stay **integer minor units** (`amount_minor`), `usd_equivalent` is `numeric` (returned as a string by the client — no JS float). No ORM (Prisma/Drizzle) — a prior interim Prisma decision was reversed.

## 2. Conventions

| Area            | Convention                                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary keys    | UUID primary keys with `gen_random_uuid()` except `profiles.id`, which references `auth.users(id)`.                                                        |
| Timestamps      | `timestamptz`, default `now()`, updated by `set_updated_at()` triggers where records are mutable.                                                          |
| Money           | Current `0001` stores original money as integer minor units plus currency. Planned `0002` adds `contributions.usd_equivalent numeric` for threshold rules. |
| Card data       | No card numbers or sensitive payment method details are stored.                                                                                            |
| Import evidence | Raw CSV row evidence is stored in `jsonb` (`payment_events.raw_payload`, `payment_import_rows.raw_row`).                                                   |
| RLS             | RLS is enabled on all operational tables in `0001`.                                                                                                        |
| Soft delete     | Not implemented in `0001`. If added later, it must be documented and enforced consistently.                                                                |
| Region scope    | Country assignment exists in `0001`; region blocks are planned in `0002`.                                                                                  |
| Audit           | Sensitive changes must write `audit_log`; table-level RLS alone is not enough.                                                                             |

## 3. ERD

```mermaid
erDiagram
  profiles ||--o{ staff_country_assignments : has
  profiles ||--o{ partners : owns
  profiles ||--o{ partner_notes : authors
  profiles ||--o{ follow_up_tasks : creates
  profiles ||--o{ communication_batches : approves
  profiles ||--o{ payment_imports : uploads
  profiles ||--o{ ai_runs : runs
  partners ||--o{ contributions : gives
  partners ||--o{ recurring_commitments : pledges
  partners ||--o{ partner_notes : has
  partners ||--o{ prayer_requests : has
  partners ||--o{ follow_up_tasks : has
  partners ||--o{ segment_members : belongs_to
  partners ||--o{ communication_messages : receives
  campaigns ||--o{ contributions : supported_by
  campaigns ||--o{ follow_up_tasks : creates
  campaigns ||--o{ communication_batches : updates
  contributions ||--o{ payment_events : promoted_from
  payment_imports ||--o{ payment_import_rows : contains
  payment_import_rows }o--|| partners : matched_to
  payment_import_rows }o--|| contributions : promotes_to
  communication_segments ||--o{ segment_members : contains
  communication_segments ||--o{ communication_batches : targets
  message_templates ||--o{ communication_batches : used_by
  communication_batches ||--o{ communication_messages : sends
```

Planned `0002` relationships:

```mermaid
erDiagram
  region_blocks ||--o{ partners : groups
  region_blocks ||--o{ country_region_defaults : defaults
  app_settings ||--o{ app_settings : stores_thresholds
```

## 4. Enum Types

| Enum                     | Values                                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `staff_role`             | `super_admin`, `admin`, `finance`, `communications`, `regional_coordinator`, `prayer_team`, `viewer`                                                                                       |
| `partner_status`         | `new`, `active`, `needs_follow_up`, `paused`, `inactive`, `do_not_contact`                                                                                                                 |
| `partnership_level`      | `prayer`, `monthly`, `quarterly`, `annual`, `major`, `one_time`, `unknown`                                                                                                                 |
| `giving_frequency`       | `monthly`, `quarterly`, `annually`, `one_time`, `irregular`, `unknown`                                                                                                                     |
| `communication_channel`  | `whatsapp`, `sms`, `email`, `phone`, `none`                                                                                                                                                |
| `payment_method`         | `flutterwave_mobile_money`, `hubtel_mobile_money`, `paystack_card`, `paystack_mobile_money`, `paystack_bank_transfer`, `mobile_money`, `paypal`, `bank_transfer`, `cash`, `check`, `other` |
| `contribution_status`    | `pending`, `succeeded`, `failed`, `refunded`, `cancelled`                                                                                                                                  |
| `acknowledgement_status` | `pending`, `drafted`, `sent`, `failed`                                                                                                                                                     |
| `attention_tier`         | `standard`, `active_year_covered`, `high_touch`                                                                                                                                            |
| `task_status`            | `open`, `in_progress`, `done`, `cancelled`                                                                                                                                                 |
| `prayer_request_status`  | `open`, `praying`, `responded`, `closed`                                                                                                                                                   |
| `message_status`         | `draft`, `queued`, `sent`, `delivered`, `failed`, `cancelled`                                                                                                                              |

Note: `payment_method` retains several provider-named values (`flutterwave_mobile_money`, `paystack_card`, `paypal`, …) from the initial draft. Under Decision 0007 no payment provider is integrated, so these are just **free labels a CSV row may carry** (how the money moved); prefer the generic values (`mobile_money`, `bank_transfer`, `cash`, `check`, `other`) and leave the rest harmless for import/migration history. No `invoice_status` enum exists — the `invoices` table was removed with the recurring-charge loop.

## 5. Staff And Authorization Tables

### `profiles`

Purpose: staff profile tied to Supabase Auth.

Fields:

- `id uuid primary key references auth.users(id)`
- `role staff_role`
- `full_name text`
- `email text`
- `is_active boolean`
- `created_at timestamptz`
- `updated_at timestamptz`

Rules:

- Inactive staff should not receive role privileges through helper functions.
- `profiles.id` is the staff identity for audit, ownership, approvals, and AI runs.

### `staff_country_assignments`

Purpose: first version of coordinator scoping by country.

Fields:

- `id uuid primary key`
- `staff_id uuid references profiles(id)`
- `country text`
- `created_at timestamptz`
- unique `(staff_id, country)`

Planned change:

- Region-block scoping should be layered on top in Phase 6. Do not remove this table until the coordinator access model is finalized.

### Helper functions

| Function                                | Purpose                                                       |
| --------------------------------------- | ------------------------------------------------------------- |
| `set_updated_at()`                      | Updates `updated_at` before mutable table updates.            |
| `current_staff_role()`                  | Returns active staff role for `auth.uid()`.                   |
| `can_manage_all()`                      | True for `super_admin` and `admin`.                           |
| `can_read_country(target_country text)` | Allows broad staff reads and future country assignment reads. |

## 6. Partner Care Tables

### `partners`

Purpose: core partner profile and status record.

Important fields:

- Identity/contact: `full_name`, `momo_phone_number`, `whatsapp_number`, `email`
- Location/church: `country`, `city`, `church`, `denomination`
- Relationship: `partner_since`, `partnership_level`, `preferred_giving_frequency`, `preferred_communication_method`
- Care: `birthday`, `status`, `tags`, `notes`, `assigned_to`
- Giving rollups: `lifetime_giving_minor`, `lifetime_giving_currency`, `last_contribution_date`, `active_year_covered_until`, `attention_tier`
- Audit: `source`, `created_by`, `created_at`, `updated_at`

Indexes:

- `partners_country_idx`
- `partners_status_idx`
- `partners_assigned_to_idx`

Planned `0002` addition:

- `region_block_id uuid references region_blocks(id)`

Implementation notes:

- Store normalized phone data in a future column or deterministic helper before matching at scale.
- Keep raw source labels for imports, but never store private sheet contents beyond needed partner fields.

### `partner_notes`

Purpose: staff notes on a partner.

Fields: `partner_id`, `author_id`, `body`, `is_sensitive`, `created_at`.

Rules:

- Sensitive notes require narrower read treatment than ordinary relationship notes.
- Partner-supplied text is untrusted in AI prompts.

### `prayer_requests`

Purpose: prayer queue and care follow-up.

Fields: `partner_id`, `request_text`, `status`, `is_sensitive`, `assigned_to`, `responded_at`, timestamps.

Rules:

- Default `is_sensitive = true`.
- Prayer team and admins manage these records in `0001` RLS.

### `follow_up_tasks`

Purpose: operational queue for calls, WhatsApp follow-ups, acknowledgement work, lapsed care, and campaign-related follow-up.

Fields: `partner_id`, `campaign_id`, `assigned_to`, `created_by`, `title`, `reason`, `channel`, `priority`, `status`, `due_on`, `completed_at`, `outcome`, timestamps.

Index:

- `follow_up_tasks_status_due_idx`

Rules:

- High-touch gifts should create priority tasks.
- Viewer role must not write tasks.

## 7. Giving Tables

### `payment_events`

Purpose: immutable intake record for all money-like signals. Under Decision 0007 the only writers are CSV import and manual finance entry.

Fields:

- Source identity: `provider` (the import source/account label, e.g. `momo_statement`, or `manual`), `provider_event_id` (the per-row dedupe key), `provider_reference`, `event_type`
- Status/evidence: `status`, `raw_payload` (the raw CSV row), `received_at`, `processed_at`
- Money: `amount_minor`, `currency`, `payment_method`
- Donor identity: `donor_display_name`, `donor_phone`, `donor_email`
- Promotion link: `contribution_id`
- Unique `(provider, provider_event_id)`

Indexes:

- `payment_events_provider_reference_idx`
- `payment_events_status_idx`

Rules:

- CSV import and manual entry both write here; there is no webhook path.
- Re-importing the same row must be idempotent (`(provider, provider_event_id)` unique).
- Events should be append-only in business logic even if the database does not yet enforce append-only triggers.

### `contributions`

Purpose: verified giving ledger.

Fields:

- Links: `partner_id`, `campaign_id`
- Gift: `contribution_date`, `amount_minor`, `currency`, `payment_method`
- Provider: `provider`, `provider_reference`, unique `(provider, provider_reference)`
- Donor display: `donor_display_name`, `donor_phone`, `donor_email`
- Status/care: `status`, `acknowledgement_status`, `attention_tier`, `annual_coverage_months`, `requires_call`, `acknowledged_at`
- Evidence: `raw_payload`
- Audit: `created_by`, timestamps

Indexes:

- `contributions_partner_date_idx`
- `contributions_campaign_idx`

Planned `0002` addition:

- `usd_equivalent numeric null`

Rules:

- Create contributions only from verified `payment_events`.
- Do not use JavaScript floats for threshold decisions.

### `recurring_commitments`

Purpose: **pledge records only** — the amount a partner has committed to give on a cadence. Under Decision 0007 nothing charges anyone; this table exists solely to answer "who has _not_ yet paid this period" and to drive the reminder list. A CSV-matched contribution in the period fulfils the pledge.

Fields:

- `partner_id`
- `amount_minor`
- `currency`
- `frequency giving_frequency`
- `status` (`active` | `paused` | `ended`)
- `day_of_month int` — when in the cycle the partner is expected to give (drives reminders)
- `next_expected_date`
- `last_fulfilled_date` — set when a matched contribution covers the period
- `channel communication_channel` — how the reminder is delivered
- `notes`
- `created_by`, timestamps

Rules:

- No provider, no subscription code, no charging — pledges are informational.
- `amount_minor` is the expected gift; a period is "paid" when a matched `contributions` row exists for the partner in that period.
- Unfulfilled by the expected date → eligible for a reminder and/or a `follow_up_task`.

> **Removed with Decision 0007:** the `invoices` table and the monthly cron that issued prefilled Paystack/Stripe charges. There is no per-cycle bill because there is nothing to charge — money is reconciled from the CSV import instead.

### `payment_imports`

Purpose: uploaded CSV payment-batch metadata (the core intake artifact under Decision 0007).

Fields:

- `provider` (the import source/account label, e.g. `momo_statement`, `bank_csv`)
- `filename`
- `status`
- `row_count`
- `matched_count`
- `ambiguous_count`
- `file_hash` (SHA-256 hex of uploaded file content; unique per provider — prevents re-uploading the same file as a new batch, migration 0022)
- `storage_path` (object path of the original file in the private `statement-vault` Storage bucket: `<provider>/<YYYY-MM>/<sha256>-<filename>`; null for batches imported before migration 0024)
- `file_size_bytes`, `content_type` (of the vaulted original, migration 0024)
 - timestamps

Rules:

- Filenames should not reveal private account numbers.
- Real payment CSV files should not be committed.
- Re-uploading the same file content for the same provider is blocked by a partial unique index on `(provider, file_hash)` — no double-counting at the batch level.
- Statement vault (migration 0024): every `import` stores the original file in the private `statement-vault` bucket *before* the batch row is written, so a batch with `storage_path` always has its source file. The bucket has no `storage.objects` policies — only the service role reads or writes; staff download via a 60-second signed URL. The `YYYY-MM` folder is the month most of the file's rows fall in.

### `payment_import_rows`

Purpose: row-level CSV evidence and matching state — the heart of the intake pipeline.

Fields:

- `import_id`
- `partner_id`
- `contribution_id`
- `raw_row jsonb`
- `match_status`
- `match_confidence numeric(5,2)`
- `notes`
- `created_at`

Rules:

- Re-importing the same row must be inert once row-hash dedupe lands.
- Matched rows promote through the same payment event path as manual finance entry.


### `cash_submissions`

Purpose: public form intake for monthly cash collections — one submission per church per month. Mirrors `intake_submissions` (migration 0012) RLS posture: anyone can insert (the public form), staff-only read/update.

Fields:

- `id uuid primary key`
- `region_id uuid references regions`
- `hub_id uuid references hubs`
- `church_id uuid references hub_churches`
- `reporting_month date` (first of month)
- `total_registered int`
- `active_partners int` (manual count)
- `new_registrations int`
- `lapsed int`
- `total_cash_minor bigint` (legacy: giver-sheet total, then the Ghana-only cedi total of Decision 0043; 0 from migration 0027)
- `given_usd_cents bigint` (migration 0027, Decision 0047: the month's giving as a US-dollar equivalent, required of every church)
- `deposits_total_minor bigint` (sum of the reported transfers, migration 0025)
- `givers_file_path text`, `givers_file_name text` (the uploaded giver sheet in the `statement-vault` bucket, `cash/<YYYY-MM>/<sha256>-<filename>`; null for typed submissions before 0025)
- `currency text` default `GHS`
- `submitted_at timestamptz`
- `status text` (`submitted` | `promoted` | `flagged`)
- `promoted_at timestamptz`
- `created_at`, `updated_at timestamptz`

Constraint:

- `unique (church_id, reporting_month)` — one form per church per month, prevents double-counting.

### `cash_submission_givers`

Purpose: the giver list within a cash submission — name, phone, amount, optional receipt reference.

Fields:

- `id uuid primary key`
- `submission_id uuid references cash_submissions` (cascade delete)
- `row_index int`
- `giver_name text` (nullable)
- `giver_phone text` (nullable)
- `amount_minor bigint` (>= 0)
- `transaction_ref text` (nullable)
- `created_at timestamptz`

Constraint:

- `unique (submission_id, transaction_ref)` — no duplicate receipt refs within a submission (Postgres treats NULLs as distinct, so empty refs don't conflict).

RLS: both tables have public insert, staff-only select, staff-only update (finance/admin/super_admin). Migration: `0021_cash_submissions.sql`.

### `cash_submission_members`

Purpose (migration 0027, Decision 0047): how the form marked each member of the church that month.

- `id uuid primary key`
- `submission_id uuid references cash_submissions` (cascade delete)
- `partner_id uuid references partners` (cascade delete)
- `status text` (`active` | `new` | `lapsed` | `remove`)
- `created_at timestamptz`
- `unique (submission_id, partner_id)`

RLS: public insert, staff-only select.

`partners` gains (migration 0028, Decision 0050): `archived_at timestamptz` and `archived_reason text`. An archived partner keeps every link (hub, church, phones, matched giving, messages) but is not counted or listed as a registered partner anywhere; re-uploading or re-adding them clears both.

`partners` gains (migration 0027): `removed_at timestamptz` and `removed_via_submission uuid references cash_submissions` (set null on delete). Set when a form marks the member Remove: they drop off the church's list on the form; the hub can restore them. Nobody is deleted.

### `cash_giving_reports`

Purpose (migration 0029, Decision 0052): the **Cash Giving Form**, separate from the Monthly Summary Form. One row per submission: a church's cash total for a month in its local currency. Several rows for the same church and month add together (no unique key).

- `id uuid primary key`
- `region_id`, `hub_id`, `church_id` (references `regions`, `hubs`, `hub_churches`)
- `reporting_month date` (first of the month)
- `currency text` (ISO code, e.g. `GHS`)
- `amount_minor bigint` (> 0; the amount as entered × 100, for every currency)
- `fx_rate numeric` (units of `currency` per US dollar), `fx_date date`, `usd_cents bigint`: the dollar equivalent at the day's rate (open.er-api.com); null until a rate is fetched, and the staff page fills them in
- `submitted_at timestamptz`

### `cash_giving_names`

Purpose (migration 0029): the names of the people who gave cash, per submission. Names only, no amounts or phones.

- `id uuid primary key`
- `report_id uuid references cash_giving_reports` (cascade delete)
- `row_index int`, `giver_name text` (1–120 characters); `unique (report_id, row_index)`

RLS on both: public insert, staff-only select.

### `cash_submission_deposits`

Purpose: the transfers (MoMo, bank, other) that carried a submission's cash to BENMP — one row each, so the cash can be traced to the statement where it arrived (Decision 0031).

Fields:

- `id uuid primary key`
- `submission_id uuid references cash_submissions` (cascade delete)
- `row_index int`
- `transaction_id text` (as the branch typed it)
- `transaction_key text` (uppercased, whitespace removed)
- `channel text` (`momo` | `bank` | `other`)
- `amount_minor bigint` (> 0)
- `deposited_on date` (from the start of the reporting month to the submission day)
- `created_at timestamptz`

Constraint:

- unique index on `transaction_key` — a transfer can be reported on one submission only.

RLS: public insert, staff-only select. Migration: `0025_cash_deposits_and_files.sql`.

## 8. Campaign Tables

### `campaigns`

Purpose: crusade/campaign records for giving attribution and reports.

Fields:

- `name`
- `country`
- `city`
- `starts_on`
- `ends_on`
- `status`
- `funding_goal_minor`
- `funding_currency`
- `souls_reported`
- `report_summary`
- `public_url`
- timestamps

Rules:

- Campaign giving should attach through `contributions.campaign_id`.
- Campaign updates can drive communication batches.

## 9. Communication Tables

### `communication_segments`

Purpose: saved partner filters for messaging.

Fields: `name`, `description`, `filter_json`, `created_by`, timestamps.

Rules:

- Segment criteria must be inspectable before bulk sending.

### `segment_members`

Purpose: materialized segment membership.

Fields:

- `segment_id`
- `partner_id`
- `added_at`
- primary key `(segment_id, partner_id)`

### `message_templates`

Purpose: reusable message bodies and provider template metadata.

Fields:

- `name`
- `channel`
- `subject`
- `body`
- `provider_template_id`
- `category`
- `language`
- `status`
- `created_by`
- timestamps

Rules:

- WhatsApp provider template status must be respected before production send.
- Prophet/prayer broadcast categories require extra approval in later phases.

### `communication_batches`

Purpose: staff-approved outbound batch.

Fields:

- `segment_id`
- `campaign_id`
- `template_id`
- `name`
- `channel`
- `status`
- `scheduled_for`
- `created_by`
- `approved_by`
- `approved_at`
- timestamps

Rules:

- Bulk sends must not dispatch without `approved_by` and `approved_at`.

### `communication_messages`

Purpose: individual outbound message status.

Fields:

- `batch_id`
- `partner_id`
- `channel`
- `recipient`
- `subject`
- `body`
- `status`
- `provider`
- `provider_message_id`
- `error_message`
- `sent_at`
- `delivered_at`
- timestamps

Index:

- `communication_messages_partner_idx`

Rules:

- Provider delivery callbacks update this table.
- Opt-outs must prevent message creation or dispatch, not only provider send.

## 10. AI And Audit Tables

### `ai_runs`

Purpose: AI workflow audit trail.

Fields:

- `user_id`
- `workflow`
- `model`
- `input_summary`
- `output_summary`
- `tool_calls jsonb`
- `status`
- `created_at`

Rules:

- Store summaries and tool metadata, not unnecessary raw sensitive prompts.
- AI inherits invoking user scope.

### `audit_log`

Purpose: security and operations evidence.

Fields:

- `actor_id`
- `action`
- `entity_table`
- `entity_id`
- `before_data jsonb`
- `after_data jsonb`
- `created_at`

Index:

- `audit_log_entity_idx`

Hub actions written here: `hub_partner_delete` (Decision 0029), `hub_partner_claim` (before: the hub-less row; after: the claimed row + `hub_label`) and `hub_partner_release` (Decision 0033). `actor_id` is null for hub actions — the hub is in the data.

### View `unassigned_givers` (migration 0026, Decision 0033)

Partners with `hub_id is null` and at least one successful payment (joined on `payments.raw_row->>'matched_partner_id'`). Columns: `id`, `full_name`, `phone` (MoMo, else WhatsApp), `country`, `last_gift_at`, `gift_count`, `recent_notes text[]` (up to 5 most recent MTN "To message" / Ecobank "Narration" values). `security_invoker`; `anon`/`authenticated` have no access, the server reads it with the service role and masks the phone before rendering. Migration 0026 also adds the expression index `payments_matched_partner_id_idx` on `(raw_row->>'matched_partner_id')`.

Rules:

- Required for imports, reconciliation, contribution corrections, message approvals/sends, role changes, provider setting changes, AI approvals, and sensitive prayer actions.

## 11. Current RLS Summary

| Area                  | Current RLS Behavior                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profiles              | Staff can select self; admins manage all.                                                                                                                   |
| Country assignments   | Admins manage; staff can select own assignments.                                                                                                            |
| Partners              | Authenticated staff can select according to `can_read_country`; finance/comms/admin/coordinator can insert; admins/assigned staff/finance/comms can update. |
| Campaigns             | Authenticated staff can select; admin/comms can write.                                                                                                      |
| Contributions         | Super admin/admin/finance can select and write.                                                                                                             |
| Payment events        | Super admin/admin/finance can write.                                                                                                                        |
| Recurring commitments | Super admin/admin/finance can write.                                                                                                                        |
| Partner notes         | Broad staff read, with narrower prayer-team handling for sensitive notes; authenticated insert.                                                             |
| Prayer requests       | Super admin/admin/prayer team can manage.                                                                                                                   |
| Follow-up tasks       | Authenticated select; non-viewer staff write.                                                                                                               |
| Communications        | Authenticated select; admin/comms write.                                                                                                                    |
| Payment imports       | Super admin/admin/finance write.                                                                                                                            |
| AI runs               | User can select own runs; admin can select all; user can insert own.                                                                                        |
| Audit log             | Admins select; authenticated users insert.                                                                                                                  |

Gap to resolve in implementation:

- Decision 0004 says "all staff see all initially; role controls writes." Current `partners_select_staff` uses `can_read_country(country)`, which currently grants broad reads to most roles but not `regional_coordinator` unless assigned. Phase 1A should deliberately choose and test the intended behavior.

## 12. Required `0002_foundation_config.sql`

Phase 1A must add:

### `region_blocks`

Purpose: configurable management/reporting groups.

Recommended fields:

- `id uuid primary key default gen_random_uuid()`
- `name text not null unique`
- `sort_order integer not null`
- `is_active boolean not null default true`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Seed values:

1. Ghana
2. Rest of Africa
3. Europe
4. UK
5. America
6. South America
7. Australia/Asia

### `country_region_defaults`

Purpose: default country-to-region-block mapping for imports.

Recommended fields:

- `id uuid primary key default gen_random_uuid()`
- `country text not null unique`
- `region_block_id uuid not null references region_blocks(id)`
- `created_at timestamptz not null default now()`

### `partners.region_block_id`

Purpose: one region block per partner, overridable by staff.

Recommended field:

- `region_block_id uuid references region_blocks(id) on delete set null`

Recommended index:

- `partners_region_block_idx`

### `app_settings`

Purpose: editable thresholds and feature kill switches.

Recommended fields:

- `key text primary key`
- `value jsonb not null`
- `description text`
- `updated_by uuid references profiles(id) on delete set null`
- `updated_at timestamptz not null default now()`

Seed keys:

- `active_year_threshold_usd = 60`
- `high_touch_threshold_usd = 100`
- `auto_send_acknowledgements = false`

### `contributions.usd_equivalent`

Purpose: threshold and reporting value in USD at gift-date rate.

Recommended field:

- `usd_equivalent numeric(18,2)`

Rule:

- Keep original currency and original amount. USD equivalent is a reporting/rules helper, not a replacement for original money.

## 13. Later Planned Tables And Columns

> **Phase numbers in this section follow the OLD `delivery-plan.md` scheme (1B, 2A, 2B, 3, 5).** The new finer spine lives in `docs/phases.md`; mapping — 1B→Phase 4 (importer), 2B→Phase 6 (CSV payment import + reconciliation), messaging→Phase 7, AI→Phase 8, snapshots→Phase 9, scale/RLS→Phase 10. `recurring_commitments` (§7) is **core** (modeled in Phase 1's schema) as a pledge record, not "later planned"; the `invoices` table was removed (Decision 0007).

| Table                                                     | Phase | Trigger                                                                      |
| --------------------------------------------------------- | ----- | ---------------------------------------------------------------------------- |
| `fx_rates`                                                | 2B    | Needed once USD-equivalent values are calculated from non-USD gifts.         |
| `claims`                                                  | 3     | Only if partner "I gave" messages would meaningfully speed CSV-row matching. |
| `monthly_snapshots`                                       | 5     | Needed for frozen month-close reports.                                       |
| `sequence_definitions`, `sequence_runs`, `sequence_steps` | 5     | Only if manual message batches become the bottleneck.                        |
| `approval_policies`                                       | 5+    | Only when per-batch approval becomes the bottleneck (srs FR-7.7).            |

Planned columns (needed by specific phases; add in that phase's migration):

| Column                                                                                                  | Phase | Why                                                                                                                       |
| ------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------- |
| `partners.normalized_phone text` + index                                                                | 1B    | E.164 canonical phone is the matching key for CSV rows and WhatsApp; text-column scans won't hold at 40k.                 |
| `payment_import_rows.row_hash text` + unique index                                                      | 2B    | CSV re-imports must be inert; each row needs its own dedupe key alongside `payment_events (provider, provider_event_id)`. |
| `partners` per-channel consent (`whatsapp_consent`, `sms_consent`, `email_consent` + timestamps/source) | 3     | FR-7.4: every send checks consent; nothing stores it today.                                                               |
| `ai_runs.input_tokens`, `ai_runs.output_tokens`, `ai_runs.cost_usd`                                     | 4     | Design-spec §8 promises per-run token/cost logging; current table has none.                                               |
| `communication_batches.second_approved_by/_at`                                                          | 5     | FR-7.6: prophet-category content needs two distinct named approvers; one `approved_by` can't express it.                  |

## 14. Seed Data

Minimum live seed should include:

- One `super_admin` staff profile.
- One `viewer` staff profile for negative permission testing.
- Region blocks from Section 12.
- `app_settings` thresholds from Section 12.
- Minimal message template drafts for acknowledgement and monthly reminder, not auto-send.

Do not seed real partner exports or statements into git.

## POC as-built: `partners` in practice (2026-07-21, Decision 0009)

The POC reads the provisioned `partners` table directly. What is actually populated differs from the MVP contract above, and the directory/giving pages are built against reality:

| Column                  | State                                                                    | Notes                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `full_name`             | populated                                                                | Not all are names. A sense gate (`isSensibleName()`) rejects three shapes: the literal `"No Name"` placeholder (14), a bare number (`"1.0"`), and sheet reference codes (`"FL73"`, `"FL1061"` — 44, from the column-shifted rows). These display as "Unknown" and get a neutral greeting, so no one is addressed as "Hi 1.0". The gate is narrow by design — it must never reject a real name. |
| `whatsapp_number`       | 13,200 / 15,329                                                          | **This is the phone**, already E.164. `mobile_number` and `email` are empty for every row.                                                                                                                                                                                                                                                                                                     |
| `church`                | all rows                                                                 | **This is the branch.** ~730 distinct values. The 927 Qodesh registrants were null until backfilled to `'Qodesh'`.                                                                                                                                                                                                                                                                             |
| `country`               | Ghana (13,156) + 60+ countries (12,936, `source like 'region_import_%'`) | Was "Ghana throughout" until the 2026-07-28 Africa/international/Italy region import (Decision 0010) — see that section below.                                                                                                                                                                                                                                                                 |
| `city`, `partner_since` | empty                                                                    | Not supplied by any import.                                                                                                                                                                                                                                                                                                                                                                    |
| `notes`                 | empty except 528 Italy rows (`source = 'region_import_italy_giving'`)    | Free-text `Amount / Payment Type`, not structured giving — see the region import section below.                                                                                                                                                                                                                                                                                                |
| `lifetime_giving_minor` | `0`                                                                      | Not maintained; giving is computed from `payments` by phone match, not read from this column.                                                                                                                                                                                                                                                                                                  |

Two populations share the table: `source = 'qodesh_registration'` (927, branch `Qodesh`) and the bulk branch import (~14,400). `source = 'send_test'` marks the single record used to prove the send path.

**Reading it**: PostgREST caps responses at 1000 rows _silently_ — `limit=20000` returns 1000 and no error. Any query spanning the whole table must page (`fetchAllRows()` in `src/lib/poc/directory.ts`).

**Giving → branch** is derived, not stored: `payments.payer_phone_e164` → `partners.whatsapp_number` → `partners.church`. There is no FK. Unmatched giving is reported as `Unattributed` and still counted in every total.

### Branch (`partners.church`) data quality — 2026-07-21

- **682 distinct usable values → 552 real branches.** 130 are spelling variants of a branch already present (case, punctuation, doubled spaces). Grouped at read time by `normalizeBranchKey()`; the rows are unchanged.
- **45 rows had shifted columns** from the import (row number in `full_name`, phone in `church`, real name in `whatsapp_number`). Verified to have zero giving, then **deleted** (migration 0004, archived to `partners_archive`). `isValidBranch()` and `isSensibleName()` remain as the guard if a future import repeats the fault.
- **~200 values are used by a single partner** and some read as people's names or notes rather than places — likely data entry into the wrong field. Not yet triaged.

**Confirmed merges (2026-07-21)**: 12 spelling groups were confirmed by staff and are merged at read time via `BRANCH_MERGES` in `src/lib/poc/directory.ts` — e.g. `KORLE GONNO`+`korlegonno` (580), `MIGHTY GOD CATHEDRAL`+`MIGTHY GOD CATHEDRAL` (110), `HOHOE MISSION`+`HOHOE` (120). Branch count: 552 → 537. Staff explicitly kept `NEW TAFO`/`OLD TAFO`/`TAFO`, `Abeka Main`/`Abeka`, `BEREKUM`/`Berekuso` and the `TESHIE *` congregations separate. `Qodesh` (928) and `QADISH` (381) are confirmed separate branches despite the two-character similarity.

### Region import: Africa/international/Italy directories (2026-07-28, Decision 0010)

`scripts/load-region-partners.ts` added 12,936 partners across 72 sheets (34 African countries, 35 international sheets covering 33 countries incl. 3 Papua New Guinea vintages and 2 Australia vintages, plus a standalone Italy giving-list sheet) from three new files in `../Data`: `AFRICA REDACTED.xlsx`, `INTL REDACTED.xlsx`, `ITALY REDACTED.xlsx`. Tagged `source = 'region_import_<file>_<sheet>'`, distinct from the Ghana `qodesh_registration`/bulk-branch/`send_test` sources; re-running the loader is idempotent (deletes every `region_import_%` row first).

- **`country` is now genuinely populated**, not a Ghana constant — every row gets an explicit country derived from the sheet it came from (never guessed from the phone number), distinct from `church` (the branch/city).
- **Phone calling codes are not hand-authored.** `src/lib/calling-codes.ts` holds only the static ITU calling code per country. The valid national-significant-number digit lengths are _calibrated from each sheet's own data_ (`calibrateNsnLengths` in the loader) rather than guessed from memory, with a cross-country fallback (any other country in the dataset, using its own calibrated lengths) for diaspora numbers written in a different country's format — common here since BENMP is Ghana-based and Ghanaian numbers turn up across several African sheets. A number matching no recognized shape is rejected and logged, never coerced into a plausible-looking but wrong E.164 value. `src/lib/phone.ts` gained `normalizePhoneForCallingCode`, the general primitive the Ghana-specific `normalizePhone` now delegates to.
- **3,864 rows were rejected, not silently dropped**: 3,267 missing phone, 44 missing name, 553 unrecognized phone shape (placeholders like "N/A", reference codes, malformed/truncated numbers). All logged with source sheet + reason. 653 further exact name+phone duplicates within a sheet were deduped.
- **Italy's Amount/Payment Type columns** (a giving/pledge list, not directory-only like the rest) are preserved as free-text `notes` — there is no reconciliation path for non-Ghana, non-CSV-import money yet (Decision 0007), so this is intentionally _not_ structured giving data.
- **Decision 0008's GDPR deferral no longer holds.** It was conditioned on "no Europe partners in play" — this import adds Italy, France, Germany, Austria, Belgium, Hungary, Netherlands, Portugal, Spain, Sweden, Switzerland, and the UK. GDPR scoping is unaddressed and should be picked up before this data is used beyond internal directory lookup.

## Hub platform tables (2026-08-24, Decision 0018)

New tables for the Ghana hub-admin platform. These are additive; the existing POC tables are untouched until the archive-and-clear cutover (Decision 0018 item 7). Seed source: `scripts/data/ghana-hubs-churches.json` (31 hubs, 807 churches, cleaned from the office workbook).

### `regions` (2026-09-09, Decision 0020)

The top of the hierarchy: **Region → Hub/Denomination → Church → BENMP Partner**.

| Column           | Type        | Notes                                                             |
| ---------------- | ----------- | ----------------------------------------------------------------- |
| `id`             | uuid pk     |                                                                   |
| `code`           | text unique | `UD_GHANA`, `UJ_GHANA`, … Stable; the app never keys off the name. |
| `name`           | text        | Display label, e.g. `UD Ghana`.                                    |
| `hub_identifier` | text        | `'number'` or `'name'` — how this region identifies a hub.         |
| `momo_required` | boolean | Whether this region's wizard collects a Ghana MoMo column (Decision 0026, migration 0013). True for UD/UJ Ghana. |
| `collects_pledge` | boolean | Whether this region's wizard collects an "Amount pledged" column (Decision 0030, migration 0024). True for RSC Ghana. |
| `sort_order`     | int         | Order in the login picker.                                         |
| `created_at`     | timestamptz |                                                                   |

Seeded with UD Ghana (`number`) and UJ Ghana (`name`). The other five regions —
Europe, North America, Africa, Eschatos, United Cities — are rows to add, not code
to write.

### `hubs`

| Column        | Type          | Notes                                                                   |
| ------------- | ------------- | ----------------------------------------------------------------------- |
| `id`          | uuid pk       |                                                                         |
| `region_id`   | uuid fk       | → `regions`. Backfilled to UD Ghana for the original 31.                |
| `hub_number`  | int, nullable | The UID in a **number** region (UD Ghana, 1–31). `null` in a name region. |
| `name`        | text          | The hub's own name — `Takoradi`, `Kpandai`. Distinct from `leader_name`. |
| `name_key`    | text          | Normalized (upper, single-spaced) identity within the region.            |
| `leader_name` | text          | Display label only — never an identifier.                               |
| `country`     | text          | `'Ghana'` for now; the split-by-country seam.                            |
| `created_at`  | timestamptz   |                                                                         |

Uniqueness is **per region**, never global: `unique(region_id, hub_number)` (partial,
where the number is non-null) and `unique(region_id, name_key)`. UD's "hub 8" and UJ's
"Kpandai" coexist, and a later region may reuse either. The pre-0010 global
`hubs_hub_number_key` is dropped.

### `hub_churches`

| Column     | Type    | Notes                                                          |
| ---------- | ------- | -------------------------------------------------------------- |
| `id`       | uuid pk |                                                                |
| `hub_id`   | uuid fk | → `hubs`                                                       |
| `name`     | text    | Title Case display form.                                       |
| `name_key` | text    | Normalized (upper, single-spaced) for matching. **Unique per hub** (`unique(hub_id, name_key)`); the same name may exist in other hubs. |
| `leader_name`  | text nullable | Branch pastor (Decision 0025, migration 0012). Empty for UD/UJ until supplied. |
| `leader_phone` | text nullable | Branch pastor's WhatsApp, as submitted. |

### `hub_accounts`

| Column                 | Type         | Notes                                                     |
| ---------------------- | ------------ | --------------------------------------------------------- |
| `id`                   | uuid pk      |                                                           |
| `hub_id`               | uuid fk, unique | One account per hub.                                   |
| `username`             | text unique  | The hub number as text in UD Ghana; `uj:<name-key>` in UJ Ghana. Vestigial since Decision 0020 — the login picker submits `hub_id`. |
| `password_hash`        | text         | scrypt (node:crypto, no external dep). Initial password = hub number in a number region, hub name in a name region — public either way, so `must_change_password` is the protection. |
| `must_change_password` | boolean      | Default `true`; login forces the change before anything else. |
| `last_login_at`        | timestamptz  |                                                           |

### `hub_ingest_batches`

| Column           | Type        | Notes                                                    |
| ---------------- | ----------- | -------------------------------------------------------- |
| `id`             | uuid pk     |                                                          |
| `hub_id`         | uuid fk     |                                                          |
| `file_name`      | text        |                                                          |
| `sheet_name`     | text        |                                                          |
| `column_map`     | jsonb       | Which columns were picked for name/phone/church.         |
| `row_count`      | int         | Rows in the uploaded sheet.                              |
| `accepted_count` | int         | Rows that became partners.                               |
| `status`         | text        | `draft` \| `submitted`.                                  |
| `created_at` / `submitted_at` | timestamptz |                                              |

### `hub_ingest_rows`

The raw audit trail: every uploaded row as it arrived, plus what became of it.

| Column      | Type    | Notes                                                          |
| ----------- | ------- | -------------------------------------------------------------- |
| `id`        | uuid pk |                                                                |
| `batch_id`  | uuid fk | → `hub_ingest_batches`                                         |
| `row_index` | int     | Position in the sheet.                                         |
| `raw`       | jsonb   | Original cell values, untouched.                               |
| `name`      | text    | Final (possibly corrected-in-preview) value.                   |
| `phone_e164`| text    | MoMo phone in E.164 (was the only phone before 0006; historical rows contain the WhatsApp number). |
| `whatsapp_phone_e164` | text nullable | WhatsApp phone in E.164 (added by 0006).       |
| `church_id` | uuid fk nullable | → `hub_churches`, after dropdown correction.          |
| `status`    | text    | `accepted` \| `removed`.                                       |
| `issues`    | jsonb   | Validation flags raised before correction, kept for audit.     |

### `partners` linkage

Hub-ingested people land in the standing `partners` table (`source = 'hub_ingest_<batch id>'`) with two new nullable columns: `hub_id` and `church_id`. `momo_phone_number` carries the Ghana MoMo E.164 phone; `whatsapp_number` carries the international WhatsApp E.164 phone; `church` (text) is set to the canonical church name for compatibility with existing branch-grouping reads.

### Archive at cutover

At the Decision 0018 cutover, current `partners`, `payments`, and `sent_messages` rows are copied to `archive.partners` / `archive.payments` / `archive.sent_messages` (same shape, plus `archived_at`) and exported to CSV files handed to the office, then deleted from the live tables. The `archive` schema is not exposed through any app surface.

As built, the archived partner table is `archive.partners_pre_hub` (only rows with `hub_id is null`, so hub uploads survived the cutover); the other three are `archive.registrations`, `archive.payments`, `archive.sent_messages`. The schema is not in PostgREST's exposed list, so it is reachable only from the SQL editor or a direct Postgres connection.

### `legacy_ghana_contacts` (migration 0007)

The archived pre-hub Ghana numbers, copied out of `archive.partners_pre_hub` so the office can send them one WhatsApp broadcast. Deliberately **not** restored into `partners` — the hub platform stays the only door for live partner data (Decision 0018).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | PK |
| `full_name` | text | May be a placeholder; `displayName()` renders it as "Unknown" |
| `whatsapp_number` | text not null, **unique** | The dedupe key — the archive holds duplicate numbers |
| `church`, `country`, `status` | text | Carried over as-is, for context in the preview |
| `last_sent_at` | timestamptz | **WhatsApp** run of 2026-08-30 (503 recipients). Not consulted by the SMS campaign |
| `sms_sent_at` | timestamptz | **SMS** campaign (migration 0008). Set per recipient as each send is accepted, so an interrupted run resumes without double-sending |
| `source_partner_id` | uuid | The `archive.partners_pre_hub` row it came from |

Populated once by migration 0007 (`insert … on conflict do nothing`, so a re-run is a no-op). RLS on, no anon policies; read server-side with the service role.

**Separation**: nothing joins this table to `partners`. Directory search, giving, reconciliation, branch grouping, partner counts and every hub surface read `partners` and never this. Its only reader is the `legacy-ghana` message audience. Consent is shared, not duplicated — the send path checks `public.opt_outs` by phone, so a STOP from this broadcast also protects the number if it later arrives through a hub upload.

### partners: pledge columns (migration 0024, Decision 0030)

| Column | Type | Notes |
| --- | --- | --- |
| `pledged_amount_minor` | bigint, null | Amount the partner has pledged, in minor units (pesewas). Never money received. Set by hub uploads in a region with `collects_pledge`. |
| `pledge_currency` | text, null | `GHS` for RSC Ghana. |
