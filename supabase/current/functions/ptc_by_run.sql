-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- ptc_by_run()
CREATE OR REPLACE FUNCTION public.ptc_by_run()
 RETURNS TABLE(run_id uuid, company_id uuid, client text, invoice_number text, period_start date, pays_on date, status text, ptc_received numeric, ptc_owed numeric, set_off numeric, short numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with owed as (
    select a.payover_run_id as run_id, -sum(x.amount) as owed
      from public.trust_creditor_entries x
      join public.payment_allocations a on a.id = x.allocation_id
     where x.party = 'client' and a.paid_to_client and a.payover_run_id is not null
     group by a.payover_run_id
  )
  select r.id, r.company_id, co.name, r.invoice_number, r.period_start,
         public.payover_pays_on(r.period_end), r.status,
         round(coalesce(r.ptc_received, 0), 2), round(o.owed, 2),
         round(o.owed - least(o.owed, greatest(0, -r.net_payover)), 2),
         round(least(o.owed, greatest(0, -r.net_payover)), 2)
    from public.payover_runs r
    join owed o on o.run_id = r.id
    join public.companies co on co.id = r.company_id
   where r.status <> 'void' and round(o.owed, 2) <> 0
     and public.has_capability('finance.view')
   order by public.payover_pays_on(r.period_end), co.name
$function$;
