-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- firm_run_settled(p_run uuid)
CREATE OR REPLACE FUNCTION public.firm_run_settled(p_run uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((
    select r.paid_at is not null
        or (r.status in ('approved', 'sent', 'paid') and coalesce(r.net_payover, 0) <= 0)
      from public.payover_runs r where r.id = p_run), false)
$function$;
