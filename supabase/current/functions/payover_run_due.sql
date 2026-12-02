-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_run_due(p_run uuid)
CREATE OR REPLACE FUNCTION public.payover_run_due(p_run uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select public.raptor_today() >= public.payover_pays_on(r.period_end) or r.released_at is not null
    from public.payover_runs r where r.id = p_run
$function$;
