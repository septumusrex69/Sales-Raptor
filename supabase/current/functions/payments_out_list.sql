-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payments_out_list()
CREATE OR REPLACE FUNCTION public.payments_out_list()
 RETURNS TABLE(kind text, id uuid, payee text, amount numeric, reference text, status text, due_on date, holder text, bank text, branch text, account_no text, company_id uuid, account_id uuid, case_number text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select 'payover', r.id, coalesce(c.name, 'Client'), r.net_payover,
         public.payment_out_reference('payover', r.invoice_number),
         case when r.status = 'approved' and r.released_at is null
                   and public.raptor_today() < public.payover_pays_on(r.period_end)
              then 'scheduled' else r.status end,
         public.payover_pays_on(r.period_end),
         c.bank_account_holder, c.bank_name, c.bank_branch_code, c.bank_account_number,
         r.company_id, null::uuid, r.invoice_number
    from public.payover_runs r
    left join public.companies c on c.id = r.company_id
   where public.has_capability('finance.view') and r.status in ('approved', 'sent') and r.net_payover > 0
  union all
  select 'refund', o.id, o.payable_to, o.amount,
         public.payment_out_reference('refund', coalesce(d.case_number, d.account_number)), 'due', null::date,
         o.bank_account_holder, o.bank_name, o.bank_branch_code, o.bank_account_number,
         d.company_id, o.account_id, d.case_number
    from public.trust_payments_out o
    left join public.debtor_accounts d on d.id = o.account_id
   where public.has_capability('finance.view') and o.paid_at is null and o.cancelled_at is null
  union all
  select 'drawing', e.id, 'Bredell Ferreira (business account)', -e.amount,
         substring(e.reason from length('Drawn to the business account - ') + 1), 'recorded',
         (e.entry_at at time zone 'Africa/Johannesburg')::date,
         f.business_account_name, f.business_bank, f.business_branch_code, f.business_account_number,
         null::uuid, null::uuid, null::text
    from public.trust_creditor_entries e
    left join public.firm_settings f on true
   where public.has_capability('finance.view')
     and e.party = 'firm' and public.firm_entry_kind(e.reason) = 'drawing'
     and e.bank_line_id is null
     and not exists (select 1 from public.bank_statement_lines x where x.trust_entry_id = e.id)
   order by 7 nulls last, 3
$function$;
