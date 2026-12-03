-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_run_corrections(p_run uuid)
CREATE OR REPLACE FUNCTION public.payover_run_corrections(p_run uuid)
 RETURNS TABLE(allocation_id uuid, corrects_payment_id uuid, corrects_received_on date, found_received_on date, restatement_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.allocation_id, p.corrects_payment_id,
         (o.received_at at time zone 'Africa/Johannesburg')::date,
         (b.received_at at time zone 'Africa/Johannesburg')::date,
         p.restatement_id
    from public.payover_run_lines l
    join public.payment_allocations a on a.id = l.allocation_id
    join public.account_payments p on p.id = a.payment_id and p.source = 'correction'
    join public.account_payments o on o.id = p.corrects_payment_id
    left join public.payment_restatements r on r.id = p.restatement_id
    left join public.account_payments b on b.id = r.payment_id
   where l.run_id = p_run and public.has_capability('finance.view')
$function$;
