-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_swordfish_import_run()
CREATE OR REPLACE FUNCTION public.protect_swordfish_import_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if (new.id, new.imported_by, new.started_at, new.clean_break, new.cutover_on,
      new.swordfish_receipts, new.swordfish_amount, new.raptor_receipts, new.raptor_amount,
      new.accounts, new.clients, new.wiped_first, new.report)
     is distinct from
     (old.id, old.imported_by, old.started_at, old.clean_break, old.cutover_on,
      old.swordfish_receipts, old.swordfish_amount, old.raptor_receipts, old.raptor_amount,
      old.accounts, old.clients, old.wiped_first, old.report) then
    raise exception 'An import run''s record is what the import did; it cannot be changed afterwards.'
      using errcode = '42501';
  end if;
  if old.completed_at is not null and new.completed_at is distinct from old.completed_at then
    raise exception 'This import run was already recorded as finished.' using errcode = '42501';
  end if;
  if old.discarded_at is not null and new.discarded_at is distinct from old.discarded_at then
    raise exception 'This import run was already recorded as taken back out.' using errcode = '42501';
  end if;
  if old.completed_at is null and new.completed_at is not null then new.completed_at := now(); end if;
  if old.discarded_at is null and new.discarded_at is not null then new.discarded_at := now(); end if;
  return new;
end
$function$;
