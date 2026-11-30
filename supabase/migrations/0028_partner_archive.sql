-- 0028: Archive hub registrations so hubs register their members afresh.
--
-- Decision 0050. A partner with `archived_at` set keeps every link it has (hub,
-- church, phones, giving matched to it, messages sent) but is not counted or
-- listed as a registered partner anywhere. Re-uploading or re-adding the person
-- clears it. Setting the flag on today's hub registrations is a data step run
-- after this migration (scripts/archive-hub-registrations.ts), not part of it.
--
-- Apply after 0027.

begin;

alter table public.partners
  add column if not exists archived_at timestamptz,
  add column if not exists archived_reason text;

create index if not exists partners_hub_registered_idx
  on public.partners(hub_id) where archived_at is null;

commit;

-- Undo:
--   begin;
--   drop index if exists public.partners_hub_registered_idx;
--   alter table public.partners drop column archived_reason, drop column archived_at;
--   commit;
