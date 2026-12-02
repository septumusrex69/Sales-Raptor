-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- bank_allocation_candidates()
CREATE OR REPLACE FUNCTION public.bank_allocation_candidates()
 RETURNS TABLE(kind text, id uuid, amount numeric, label text, reference text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select 'payover', r.id, r.net_payover,
         coalesce(r.invoice_number, 'Payover') || ' - ' || coalesce(c.name, 'client')
           || case when r.status = 'paid' then ' (marked paid)' else '' end,
         public.payment_out_reference('payover', r.invoice_number)
    from public.payover_runs r left join public.companies c on c.id = r.company_id
   where public.has_capability('finance.view')
     and (r.status in ('approved', 'sent')
          or (r.status = 'paid' and not exists (select 1 from public.bank_statement_lines x where x.payover_run_id = r.id)))
  union all
  select 'refund', o.id, o.amount,
         'Refund to ' || o.payable_to || case when o.paid_at is not null then ' (marked paid)' else '' end,
         public.payment_out_reference('refund', coalesce(d.case_number, d.account_number))
    from public.trust_payments_out o
    left join public.debtor_accounts d on d.id = o.account_id
   where public.has_capability('finance.view') and o.bank_line_id is null and o.cancelled_at is null
  union all
  select 'business_transfer', e.id, -e.amount,
         substring(e.reason from length('Drawn to the business account - ') + 1),
         null::text
    from public.trust_creditor_entries e
   where public.has_capability('finance.view') and e.party = 'firm'
     and public.firm_entry_kind(e.reason) = 'drawing'
     and not exists (select 1 from public.bank_statement_lines x where x.trust_entry_id = e.id)
$function$;
