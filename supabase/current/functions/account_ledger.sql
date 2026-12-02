-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_ledger(p_account uuid)
CREATE OR REPLACE FUNCTION public.account_ledger(p_account uuid)
 RETURNS TABLE(payment_id uuid, received_at timestamp with time zone, captured_at timestamp with time zone, reversed boolean, reversal_reason text, paid_to_client boolean, amount numeric, receipt_fee numeric, to_interest numeric, to_costs numeric, to_capital numeric, excess_credit numeric, commission numeric, commission_vat numeric, to_client numeric, due_to_bf numeric, needs_rate boolean, capital_after numeric, interest_after numeric, costs_after numeric, run_invoice text, run_status text, run_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_capital numeric;
  v_interest numeric;
  v_costs numeric;
  rec record;
begin
  -- ADMINISTRATOR ONLY. security definer, so row-level security does not apply. IS DISTINCT
  -- FROM, NOT <>: an unauthenticated caller gets NULL from current_user_role(), and
  -- `null <> 'Administrator'` is NULL rather than true.
  if not public.has_capability('finance.view') then
    raise exception 'Trust is for people with finance access.' using errcode = '42501';
  end if;

  /* THE OPENING POSITION: what the account started the engine's life owing. Capital handed over,
     every rand of recoverable interest ever accrued, and every fee ever raised that may be
     recovered -- before any of it was paid. The walk below takes payments off it in order. */
  select coalesce(d.capital_handed_over, 0) into v_capital
    from public.debtor_accounts d where d.id = p_account;
  select coalesce(sum(amount_recoverable), 0) into v_interest
    from public.account_interest_accruals where account_id = p_account;
  select coalesce(sum(f.amount_excl_vat + coalesce(f.vat_amount, 0)), 0) into v_costs
    from public.account_fees f
   where f.account_id = p_account and f.cancelled_at is null and f.billed is not false;
  /* The receipt fees below are already in that total, so each line adds nothing and only takes. */

  for rec in
    select p.id, p.received_at, p.created_at, p.reversed_at, p.reversal_reason, p.paid_to_client,
           p.amount,
           a.receipt_fee_excl, a.receipt_fee_vat, a.to_interest, a.to_costs, a.to_capital,
           a.excess_credit, a.commission, a.commission_vat, a.to_client, a.due_to_bf, a.status,
           r.invoice_number, r.status as run_status, r.id as run_id
      from public.account_payments p
      left join public.payment_allocations a on a.payment_id = p.id
      left join public.payover_runs r on r.id = a.payover_run_id
     where p.account_id = p_account and not p.is_demo
     order by p.created_at, p.id
  loop
    payment_id := rec.id;
    received_at := rec.received_at;
    captured_at := rec.created_at;
    reversed := rec.reversed_at is not null or rec.status = 'reversed';
    reversal_reason := rec.reversal_reason;
    paid_to_client := coalesce(rec.paid_to_client, false);
    amount := rec.amount;
    receipt_fee := coalesce(rec.receipt_fee_excl, 0) + coalesce(rec.receipt_fee_vat, 0);
    to_interest := coalesce(rec.to_interest, 0);
    to_costs := coalesce(rec.to_costs, 0);
    to_capital := coalesce(rec.to_capital, 0);
    excess_credit := coalesce(rec.excess_credit, 0);
    commission := coalesce(rec.commission, 0);
    commission_vat := coalesce(rec.commission_vat, 0);
    to_client := coalesce(rec.to_client, 0);
    due_to_bf := coalesce(rec.due_to_bf, 0);
    needs_rate := rec.status = 'needs_rate';
    run_invoice := rec.invoice_number;
    run_status := rec.run_status;
    run_id := rec.run_id;

    /* A REVERSED LINE MOVES NOTHING. It is shown because it happened, not because it counts. */
    if not reversed then
      v_capital := v_capital - to_capital;
      v_interest := v_interest - to_interest;
      v_costs := v_costs - to_costs;
    end if;
    capital_after := v_capital;
    interest_after := v_interest;
    costs_after := v_costs;
    return next;
  end loop;
end $function$;
