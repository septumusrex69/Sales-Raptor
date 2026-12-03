-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payments_posted(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.payments_posted(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(payment_id uuid, allocation_id uuid, account_id uuid, case_number text, account_number text, debtor text, client text, received_on date, approved_on date, approved_by_name text, amount numeric, paid_to_client boolean, method text, reference text, bank_description text, source text, status text, engine_version text, computed_at timestamp with time zone, run_invoice text, run_status text, run_paid_on date, reversed_on date, reversal_reason text, receipt_fee_excl numeric, receipt_fee_vat numeric, to_interest numeric, to_receipt_fees numeric, to_fees numeric, to_costs numeric, to_capital numeric, excess numeric, commission numeric, commission_vat numeric, to_client numeric, due_to_bf numeric, commission_rate numeric, vat_rate numeric, interest_total numeric, interest_cant numeric, interest_retained numeric, interest_before numeric, interest_after numeric, rf_total numeric, rf_cant numeric, rf_retained numeric, fees_total numeric, fees_cant numeric, fees_retained numeric, costs_before numeric, costs_after numeric, capital_before numeric, capital_after numeric, fees_raised numeric, interest_posted numeric, payments_banked numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    p.id, a.id, p.account_id,
    d.case_number, d.account_number,
    public.debtor_full_name(d.debtor_first_name, d.debtor_second_name, d.debtor_surname),
    c.name,
    (p.received_at at time zone 'Africa/Johannesburg')::date,
    (p.approved_at at time zone 'Africa/Johannesburg')::date,
    ap.name,
    p.amount, p.paid_to_client, p.method, p.reference,
    l.description, p.source,
    a.status, a.engine_version, a.computed_at,
    r.invoice_number, r.status, (r.paid_at at time zone 'Africa/Johannesburg')::date,
    (p.reversed_at at time zone 'Africa/Johannesburg')::date, p.reversal_reason,
    a.receipt_fee_excl, a.receipt_fee_vat,
    a.to_interest, a.to_receipt_fee, a.to_fees, a.to_costs,
    a.to_capital, a.excess_credit,
    a.commission, a.commission_vat, a.to_client, a.due_to_bf,
    a.commission_rate, a.vat_rate,
    a.interest_total, a.interest_cant, a.interest_retained,
    a.interest_before, a.interest_after,
    a.rf_total, a.rf_cant, a.rf_retained,
    a.fees_total, a.fees_cant, a.fees_retained,
    a.costs_before, a.costs_after,
    a.capital_before, a.capital_after,
    /*
     * AND THREE FIGURES OFF THE LEDGER ITSELF, read now rather than stored.
     *
     * THE FIRM: "we can double check every single thing that comes in." The columns above are what
     * the engine WROTE; these are what the account's own rows ADD UP TO today. They are not the
     * same question, and a screen that only showed the first could not answer the one the firm
     * asked -- an allocation can be internally perfect and still sit on an account whose ledger
     * says something else, which is exactly what a reversal that half-ran looks like.
     */
    coalesce((select sum(f.amount_excl_vat + coalesce(f.vat_amount, 0))
                from public.account_fees f
               where f.account_id = p.account_id
                 and public.fee_stands(f.cancelled_at, f.legacy_name)
                 and f.billed is not false), 0),
    coalesce((select sum(ia.amount_recoverable)
                from public.account_interest_accruals ia
               where ia.account_id = p.account_id), 0),
    coalesce((select sum(p2.amount) from public.account_payments p2
               where p2.account_id = p.account_id and p2.reversed_at is null
                 and p2.approved_at is not null and not p2.is_demo), 0)
  from public.account_payments p
  join public.payment_allocations a on a.payment_id = p.id
  join public.debtor_accounts d on d.id = p.account_id
  left join public.companies c on c.id = d.company_id
  left join public.profiles ap on ap.id = p.approved_by
  left join public.bank_statement_lines l on l.payment_id = p.id
  left join public.payover_runs r on r.id = a.payover_run_id
  where public.has_capability('finance.view')
    and not p.is_demo
    and (p_from is null or (p.received_at at time zone 'Africa/Johannesburg')::date >= p_from)
    and (p_to is null or (p.received_at at time zone 'Africa/Johannesburg')::date <= p_to)
  order by (p.received_at at time zone 'Africa/Johannesburg')::date desc, p.amount desc
$function$;
