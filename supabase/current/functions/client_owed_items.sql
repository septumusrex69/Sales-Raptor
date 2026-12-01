-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_owed_items(p_company uuid)
CREATE OR REPLACE FUNCTION public.client_owed_items(p_company uuid)
 RETURNS TABLE(kind text, id uuid, label text, due_on date, owed numeric, paid numeric, remaining numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from (
    select 'shortfall'::text as kind, r.id as id, r.invoice_number as label, public.payover_pays_on(r.period_end) as due_on,
           round(-r.net_payover, 2) as owed, public.client_run_paid(r.id) as paid,
           round(-r.net_payover - public.client_run_paid(r.id), 2) as remaining
      from public.payover_runs r
      left join public.payover_runs n on n.id = r.carried_out_run_id
     where r.company_id = p_company
       and r.status in ('approved', 'sent', 'paid')
       and r.net_payover < 0
       and r.settled_direct_receipt_id is null
       and (r.carried_out_run_id is null or public.payover_run_is_open(n.status))
    union all
    select 'invoice', c.id, coalesce(c.invoice_number, c.description), c.raised_on,
           round(c.amount + c.vat, 2), public.client_charge_paid(c.id),
           round(c.amount + c.vat - public.client_charge_paid(c.id), 2)
      from public.client_charges c
     where c.company_id = p_company and c.settlement = 'invoice'
       and c.cancelled_at is null and c.paid_at is null
  ) x
  where x.remaining > 0
    and (public.has_capability('finance.view') or public.has_capability('business.view'))
  order by x.due_on, x.label
$function$;
