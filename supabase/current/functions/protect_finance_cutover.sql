-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_finance_cutover()
CREATE OR REPLACE FUNCTION public.protect_finance_cutover()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.finance_cutover_at is distinct from old.finance_cutover_at
     and exists (select 1 from public.payment_allocations limit 1) then
    new.finance_cutover_at := old.finance_cutover_at;
  end if;
  return new;
end $function$;
