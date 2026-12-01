-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payments_out_paid(p_since date)
CREATE OR REPLACE FUNCTION public.payments_out_paid(p_since date)
 RETURNS TABLE(kind text, id uuid, payee text, amount numeric, reference text, paid_at timestamp with time zone, paid_reference text, confirmed boolean, statement_date date, company_id uuid, account_id uuid, case_number text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with out_rows as (
    select 'payover'::text as kind, r.id, coalesce(c.name, 'Client') as payee, r.net_payover as amount,
           public.payment_out_reference('payover', r.invoice_number) as reference, r.paid_at,
           r.eft_reference as paid_reference, x.txn_date as statement_date,
           r.company_id, null::uuid as account_id, r.invoice_number as case_number
      from public.payover_runs r
      left join public.companies c on c.id = r.company_id
      left join lateral (select min(l.txn_date) as txn_date from public.bank_statement_lines l
                          where l.payover_run_id = r.id) x on true
     where r.status = 'paid'
    union all
    select 'refund', o.id, o.payable_to, o.amount,
           public.payment_out_reference('refund', coalesce(d.case_number, d.account_number)), o.paid_at,
           o.paid_reference, l.txn_date, d.company_id, o.account_id, d.case_number
      from public.trust_payments_out o
      left join public.debtor_accounts d on d.id = o.account_id
      left join public.bank_statement_lines l on l.id = o.bank_line_id
     where o.paid_at is not null and o.cancelled_at is null
    union all
    select 'business_transfer', e.id, 'Bredell Ferreira (business account)', -e.amount,
           substring(e.reason from length('Drawn to the business account - ') + 1), e.entry_at,
           substring(e.reason from length('Drawn to the business account - ') + 1),
           coalesce(l1.txn_date, l2.txn_date), null::uuid, null::uuid, null::text
      from public.trust_creditor_entries e
      left join public.bank_statement_lines l1 on l1.id = e.bank_line_id
      left join lateral (select min(x.txn_date) as txn_date from public.bank_statement_lines x
                          where x.trust_entry_id = e.id) l2 on true
     where e.party = 'firm' and public.firm_entry_kind(e.reason) = 'drawing'
  )
  select o.kind, o.id, o.payee, o.amount, o.reference, o.paid_at, o.paid_reference,
         o.statement_date is not null, o.statement_date, o.company_id, o.account_id, o.case_number
    from out_rows o
   where public.has_capability('finance.view')
     and (o.statement_date is null or o.statement_date >= p_since)
   order by (o.statement_date is not null), o.paid_at desc nulls last
$function$;
