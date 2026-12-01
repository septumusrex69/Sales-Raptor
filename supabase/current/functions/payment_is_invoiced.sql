-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payment_is_invoiced(p_payment uuid)
CREATE OR REPLACE FUNCTION public.payment_is_invoiced(p_payment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.payment_allocations a
     where a.payment_id = p_payment
       and public.allocation_is_invoiced(a.payover_run_id))
$function$;
