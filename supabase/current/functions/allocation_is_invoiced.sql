-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- allocation_is_invoiced(p_run uuid)
CREATE OR REPLACE FUNCTION public.allocation_is_invoiced(p_run uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (select r.status in ('approved', 'sent', 'paid') from public.payover_runs r where r.id = p_run),
    false)
$function$;
