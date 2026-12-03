-- 0029: Cash Giving Form — each church's cash for the month, and who gave it.
--
-- Decision 0052. Separate from the Monthly Summary Form (`cash_submissions`). A
-- church enters one cash total in its local currency plus the names of the people
-- who gave cash; there are no per-person amounts and no phone numbers. Several
-- submissions for the same church and month add together, so there is no unique
-- (church, month). The amount is converted to US dollars for display at the day's
-- rate; `usd_cents` and `fx_rate` stay null if the rate could not be fetched at
-- submit time, and the staff page fills them in on its next read.

begin;

create table public.cash_giving_reports (
  id uuid primary key default gen_random_uuid(),
  region_id uuid not null references public.regions(id),
  hub_id uuid not null references public.hubs(id),
  church_id uuid not null references public.hub_churches(id),
  reporting_month date not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- The amount as entered, times 100 (two decimals for every currency).
  amount_minor bigint not null check (amount_minor > 0),
  -- Units of `currency` per US dollar, and the US-dollar equivalent in cents.
  fx_rate numeric,
  fx_date date,
  usd_cents bigint check (usd_cents >= 0),
  submitted_at timestamptz not null default now()
);

create index cash_giving_reports_month_idx on public.cash_giving_reports(reporting_month);
create index cash_giving_reports_church_idx on public.cash_giving_reports(church_id);

create table public.cash_giving_names (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.cash_giving_reports(id) on delete cascade,
  row_index int not null,
  giver_name text not null check (length(giver_name) between 1 and 120),
  unique (report_id, row_index)
);

alter table public.cash_giving_reports enable row level security;
alter table public.cash_giving_names enable row level security;

create policy cash_giving_reports_insert_public
  on public.cash_giving_reports for insert with check (true);
create policy cash_giving_reports_select_staff
  on public.cash_giving_reports for select using (auth.role() = 'authenticated');
create policy cash_giving_names_insert_public
  on public.cash_giving_names for insert with check (true);
create policy cash_giving_names_select_staff
  on public.cash_giving_names for select using (auth.role() = 'authenticated');

commit;

-- Undo:
--   begin;
--   drop table public.cash_giving_names;
--   drop table public.cash_giving_reports;
--   commit;
