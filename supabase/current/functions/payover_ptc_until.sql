-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_ptc_until(p_period_end date)
CREATE OR REPLACE FUNCTION public.payover_ptc_until(p_period_end date)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select case when public.ptc_on_next_payover()
              then public.payover_pays_on(p_period_end) - 1
              else p_period_end end
$function$;
