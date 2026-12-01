-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- recompute_payover_runs_after_delete()
CREATE OR REPLACE FUNCTION public.recompute_payover_runs_after_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r uuid;
begin
  for r in select distinct run_id from gone loop
    perform public.recompute_payover_run(r);
  end loop;
  return null;
end $function$;
