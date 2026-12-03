-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_buildable(p_period_start date)
CREATE OR REPLACE FUNCTION public.payover_buildable(p_period_start date)
 RETURNS TABLE(company_id uuid, client text, client_code text, payments integer, received numeric, run_id uuid, run_status text, invoice_number text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with bounds as (
    select (p_period_start::timestamp) at time zone 'Africa/Johannesburg' as lo,
           ((public.payover_cycle_end(p_period_start) + 1)::timestamp) at time zone 'Africa/Johannesburg' as hi
  ),
  money as (
    select d.company_id,
           count(*)::integer as payments,
           sum(coalesce(a.payment_amount, 0)) as received
      from public.payment_allocations a
      join public.account_payments p on p.id = a.payment_id
      join public.debtor_accounts d on d.id = a.account_id
      cross join bounds b
     where a.status <> 'reversed'
       and not p.is_demo
       and public.payover_run_takes(d.company_id, p_period_start, a.paid_to_client, public.payment_cycle_day(p)) is not null
     group by d.company_id
  )
  select c.id, c.name, c.code,
         coalesce(m.payments, 0), coalesce(m.received, 0),
         r.id, r.status, r.invoice_number
    from public.companies c
    left join money m on m.company_id = c.id
    left join public.payover_runs r
           on r.company_id = c.id and r.period_start = p_period_start and r.status <> 'void'
   where public.has_capability('finance.view')
     and (coalesce(m.payments, 0) > 0 or r.id is not null)
   order by coalesce(m.received, 0) desc, c.name
$function$;
