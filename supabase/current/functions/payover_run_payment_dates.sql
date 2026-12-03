-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_run_payment_dates(p_run uuid)
CREATE OR REPLACE FUNCTION public.payover_run_payment_dates(p_run uuid)
 RETURNS TABLE(allocation_id uuid, payment_id uuid, paid_to_client boolean, received_on date, captured_on date, approved_on date, cycle_on date, late boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.allocation_id, p.id, coalesce(p.paid_to_client, false),
         (p.received_at at time zone 'Africa/Johannesburg')::date,
         coalesce(p.captured_on, (p.created_at at time zone 'Africa/Johannesburg')::date),
         coalesce(p.allocated_on, (p.approved_at at time zone 'Africa/Johannesburg')::date),
         public.payment_cycle_day(p),
         l.late
    from public.payover_run_lines l
    join public.payment_allocations a on a.id = l.allocation_id
    join public.account_payments p on p.id = a.payment_id
   where l.run_id = p_run and public.has_capability('finance.view')
$function$;
