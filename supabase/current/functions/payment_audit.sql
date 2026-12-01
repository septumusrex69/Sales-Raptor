-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payment_audit(p_payment uuid)
CREATE OR REPLACE FUNCTION public.payment_audit(p_payment uuid)
 RETURNS TABLE(at timestamp with time zone, what text, who text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from (
    select p.created_at as at,
           (case p.source when 'swordfish' then 'Imported from Swordfish'
                          when 'demo' then 'Demo data'
                          else 'Captured' end
             || coalesce(' · reference ' || nullif(p.reference, ''), '')) as what,
           coalesce(pr.name, '—') as who
      from public.account_payments p
      left join public.profiles pr on pr.id = p.created_by
     where p.id = p_payment
    union all
    select f.created_at,
           'Receipt fee ' || to_char(f.amount_excl_vat + coalesce(f.vat_amount, 0), 'FM999G999D00')
             || ' charged (Annexure B item 9)'
             || coalesce(' · cancelled: ' || f.cancel_reason, ''),
           '—'
      from public.account_fees f
     where f.payment_id = p_payment and f.annexure_item = '9' and f.source = 'raptor'
    union all
    select a.computed_at,
           'Allocated by engine ' || a.engine_version
             || case when a.status = 'needs_rate' then ' · no commission rate' else '' end
             || case when a.status = 'reversed' then ' · since reversed' else '' end,
           '—'
      from public.payment_allocations a where a.payment_id = p_payment
    union all
    select r.created_at, 'Added to run ' || r.invoice_number, '—'
      from public.payment_allocations a join public.payover_runs r on r.id = a.payover_run_id
     where a.payment_id = p_payment
    union all
    select r.approved_at, 'Run ' || r.invoice_number || ' approved', coalesce(pr.name, '—')
      from public.payment_allocations a join public.payover_runs r on r.id = a.payover_run_id
      left join public.profiles pr on pr.id = r.approved_by
     where a.payment_id = p_payment and r.approved_at is not null
    union all
    select r.sent_at, 'Remittance advice ' || r.invoice_number || ' emailed', '—'
      from public.payment_allocations a join public.payover_runs r on r.id = a.payover_run_id
     where a.payment_id = p_payment and r.sent_at is not null
    union all
    select r.paid_at, 'Paid over · EFT ' || coalesce(r.eft_reference, ''), '—'
      from public.payment_allocations a join public.payover_runs r on r.id = a.payover_run_id
     where a.payment_id = p_payment and r.paid_at is not null
    union all
    select p.reversed_at, 'Reversed · ' || coalesce(p.reversal_reason, 'no reason given'), '—'
      from public.account_payments p where p.id = p_payment and p.reversed_at is not null
  ) t
  where public.has_capability('finance.view')
  order by 1
$function$;
