-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- ptc_ageing()
CREATE OR REPLACE FUNCTION public.ptc_ageing()
 RETURNS TABLE(company_id uuid, client text, owed numeric, since date, run_id uuid, invoice_number text, invoiced boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with recursive head as (
    select r.id, r.company_id, r.net_payover, r.period_end, r.invoice_number, r.id as cur
      from public.payover_runs r
     where r.status <> 'void' and r.net_payover < 0 and r.carried_out_run_id is null
       and r.settled_direct_receipt_id is null
  ), back as (
    select h.id as head_id, h.cur, (select period_end from public.payover_runs where id = h.cur) as period_end
      from head h
    union all
    select b.head_id, p.id, p.period_end
      from back b join public.payover_runs p on p.carried_out_run_id = b.cur
  ), first as (
    select head_id, min(period_end) as first_end from back group by head_id
  )
  select h.company_id, co.name, round(-h.net_payover - public.client_run_paid(h.id), 2),
         public.payover_pays_on(f.first_end), h.id, h.invoice_number,
         public.payover_pays_on(f.first_end) <= public.raptor_today()
    from head h
    join first f on f.head_id = h.id
    join public.companies co on co.id = h.company_id
   where public.has_capability('finance.view')
   order by public.payover_pays_on(f.first_end), co.name
$function$;
