-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_cycle_end(p_start date)
CREATE OR REPLACE FUNCTION public.payover_cycle_end(p_start date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
AS $function$ select (p_start + interval '1 month - 1 day')::date $function$;
