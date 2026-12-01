-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_pays_on(p_period_end date)
CREATE OR REPLACE FUNCTION public.payover_pays_on(p_period_end date)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select (p_period_end
          + make_interval(months => coalesce(
              (select payover_lag_months from public.firm_settings limit 1), 1))
          + interval '1 day')::date
$function$;
