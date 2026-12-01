-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_bank_statement(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.trust_bank_statement(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(id uuid, txn_date date, amount numeric, balance numeric, description text, direction text, reference text, status text, what text, case_number text, account_id uuid, run_id uuid, run_invoice text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id, l.txn_date, l.amount, l.balance, l.description, l.direction, l.reference, l.status,
         case
           when l.returned_payment_id is not null then 'Returned unpaid'
           when l.allocation_kind = 'payover' or l.payover_run_id is not null then 'Payover to the client'
           when l.allocation_kind = 'refund' then 'Refund'
           when l.allocation_kind = 'business_transfer' then 'Transfer to the business account'
           when l.allocation_kind = 'business_transfer_in' then 'From the business account'
           when l.allocation_kind = 'bank_charge' then 'Bank charge'
           when l.allocation_kind = 'bank_interest' then 'Bank interest'
           when l.allocation_kind = 'other' then coalesce(nullif(l.allocation_reason, ''), 'Other')
           when l.payment_id is not null or (l.account_id is not null and l.direction = 'credit') then 'Debtor’s payment'
           when l.status = 'excluded' then 'Bank note, no money moved'
           when l.direction = 'credit' then 'Needs an account'
           else 'Not yet allocated'
         end,
         a.case_number, a.id, r.id, r.invoice_number
    from public.bank_statement_lines l
    left join public.account_payments rp on rp.id = l.returned_payment_id
    left join public.debtor_accounts a on a.id = coalesce(l.account_id, rp.account_id)
    left join public.payover_runs r on r.id = l.payover_run_id
   where public.has_capability('finance.view')
     and (p_from is null or l.txn_date >= p_from)
     and (p_to is null or l.txn_date <= p_to)
   order by l.txn_date desc, l.imported_at desc, l.line_key desc
$function$;
