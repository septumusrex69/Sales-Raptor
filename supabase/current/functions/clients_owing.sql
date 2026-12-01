-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- clients_owing()
CREATE OR REPLACE FUNCTION public.clients_owing()
 RETURNS TABLE(company_id uuid, client text, code text, from_payovers numeric, from_invoices numeric, total numeric, oldest_due date, items integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with items as (
    select r.company_id, 'shortfall'::text as kind, public.payover_pays_on(r.period_end) as due_on,
           round(-r.net_payover - public.client_run_paid(r.id), 2) as remaining
      from public.payover_runs r
      left join public.payover_runs n on n.id = r.carried_out_run_id
     where r.status in ('approved', 'sent', 'paid')
       and r.net_payover < 0
       and r.settled_direct_receipt_id is null
       and (r.carried_out_run_id is null or public.payover_run_is_open(n.status))
    union all
    select c.company_id, 'invoice', c.raised_on, round(c.amount + c.vat - public.client_charge_paid(c.id), 2)
      from public.client_charges c
     where c.settlement = 'invoice' and c.cancelled_at is null and c.paid_at is null
  )
  select i.company_id, co.name, co.code,
         coalesce(sum(i.remaining) filter (where i.kind = 'shortfall'), 0),
         coalesce(sum(i.remaining) filter (where i.kind = 'invoice'), 0),
         sum(i.remaining), min(i.due_on), count(*)::integer
    from items i
    join public.companies co on co.id = i.company_id
   where i.remaining > 0
     and (public.has_capability('finance.view') or public.has_capability('business.view'))
   group by i.company_id, co.name, co.code
   order by min(i.due_on), co.name
$function$;
