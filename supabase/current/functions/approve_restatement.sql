-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- approve_restatement(p_id uuid)
CREATE OR REPLACE FUNCTION public.approve_restatement(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.payment_restatements%rowtype;
  c jsonb; f jsonb; line jsonb; n jsonb; x public.account_payments%rowtype;
  v_corr uuid; v_alloc uuid; v_posted integer := 0; v_covered date;
begin
  if public.current_user_role() is distinct from 'Administrator'
     or not public.has_capability('payment.approve') or not public.has_capability('finance.view') then
    raise exception 'A correction is approved by an Administrator with Approve a payment.' using errcode = '42501';
  end if;
  select * into r from public.payment_restatements where id = p_id for update;
  if not found then raise exception 'No such correction.' using errcode = 'P0002'; end if;
  if r.status <> 'proposed' then raise exception 'That correction is already %.', r.status using errcode = '22023'; end if;
  /* S20 review: two corrections on one account approved at once would both post against the same history. The
     account row is held until this commits; the figures are worked out again AFTER the lock, so the second one
     finds the account changed and is refused. */
  perform 1 from public.debtor_accounts where id = r.account_id for update;

  c := public.restatement_compute(r.payment_id);
  f := public.restatement_figures(c);
  if f ->> 'blocked' is not null then
    raise exception '%', f ->> 'blocked' using errcode = '22023';
  end if;
  if (f -> 'lines') is distinct from (r.figures -> 'lines')
     or (f ->> 'interest_correction') is distinct from (r.figures ->> 'interest_correction')
     or (f ->> 'capital_correction') is distinct from (r.figures ->> 'capital_correction')
     or (f ->> 'client_correction') is distinct from (r.figures ->> 'client_correction')
     or (f ->> 'firm_correction') is distinct from (r.figures ->> 'firm_correction') then
    raise exception 'The account has changed since this correction was proposed. Cancel it and propose it again.'
      using errcode = '22023';
  end if;

  for line in select value from jsonb_array_elements(f -> 'lines') loop
    select * into x from public.account_payments where id = (line ->> 'payment_id')::uuid;
    n := c -> 'new' -> (line ->> 'payment_id');
    if not (line ->> 'was_split')::boolean then
      update public.account_payments
         set approved_at = public.raptor_now(), approved_by = auth.uid(), allocated_on = public.raptor_today(),
             restatement_id = r.id
       where id = x.id and approved_at is null;
      insert into public.payment_allocations (
        payment_id, account_id, payment_amount, half_a, receipt_fee_excl, receipt_fee_vat,
        to_interest, to_costs, to_capital, excess_credit, to_receipt_fee, to_fees,
        commission, commission_vat, to_client, due_to_bf, capital_before, capital_after, commission_rate, vat_rate,
        paid_to_client, status, engine_version, computed_at, excess_disposal,
        interest_total, interest_cant, interest_retained, interest_before, interest_after,
        rf_total, rf_cant, rf_retained, fees_total, fees_cant, fees_retained, costs_before, costs_after)
      select x.id, x.account_id, a.payment_amount, a.half_a, a.receipt_fee_excl, a.receipt_fee_vat,
        a.to_interest, a.to_costs, a.to_capital, a.excess_credit, a.to_receipt_fee, a.to_fees,
        a.commission, a.commission_vat, a.to_client, a.due_to_bf, a.capital_before, a.capital_after, a.commission_rate, a.vat_rate,
        a.paid_to_client, a.status, coalesce(a.engine_version, '') || ' s20-restated', public.raptor_now(), a.excess_disposal,
        a.interest_total, a.interest_cant, a.interest_retained, a.interest_before, a.interest_after,
        a.rf_total, a.rf_cant, a.rf_retained, a.fees_total, a.fees_cant, a.fees_retained, a.costs_before, a.costs_after
        from jsonb_populate_record(null::public.payment_allocations, n) a;
      if c -> 'fees_new' -> (line ->> 'payment_id') is not null then
        insert into public.account_fees (
          account_id, annexure_item, tariff_effective_from, description, amount_excl_vat, vat_rate, vat_amount,
          counts_toward_fee_cap, incurred_at, source, payment_id, billed, action_code)
        select x.account_id, '9', fe.tariff_effective_from, fe.description, fe.amount_excl_vat, fe.vat_rate, fe.vat_amount,
               fe.counts_toward_fee_cap, fe.incurred_at, 'raptor', x.id, true, fe.action_code
          from jsonb_populate_record(null::public.account_fees, c -> 'fees_new' -> (line ->> 'payment_id')) fe;
      end if;
      v_posted := v_posted + 1;
    elsif (line ->> 'changed')::boolean then
      insert into public.account_payments (
        account_id, received_at, amount, method, reference, details, source, paid_to_client, created_by,
        corrects_payment_id, restatement_id, captured_on)
      values (x.account_id, x.received_at, 0, 'Correction', x.reference,
        'Correction to the payment of ' || to_char((line ->> 'day')::date, 'FMDD Mon YYYY')
          || ': a payment of ' || to_char((c ->> 'day')::date, 'FMDD Mon YYYY') || ' was found late',
        'correction', x.paid_to_client, auth.uid(), x.id, r.id,
        coalesce(x.captured_on, (x.created_at at time zone 'Africa/Johannesburg')::date))
      returning id into v_corr;
      insert into public.payment_allocations (
        payment_id, account_id, payment_amount, half_a, receipt_fee_excl, receipt_fee_vat,
        to_interest, to_costs, to_capital, excess_credit, to_receipt_fee, to_fees,
        commission, commission_vat, to_client, due_to_bf, capital_before, capital_after, commission_rate, vat_rate,
        paid_to_client, status, engine_version, computed_at, interest_before, interest_after, costs_before, costs_after)
      values (v_corr, x.account_id, 0,
        (line -> 'delta' ->> 'half_a')::numeric, (line -> 'delta' ->> 'receipt_fee_excl')::numeric,
        (line -> 'delta' ->> 'receipt_fee_vat')::numeric,
        (line -> 'delta' ->> 'to_interest')::numeric, (line -> 'delta' ->> 'to_costs')::numeric,
        (line -> 'delta' ->> 'to_capital')::numeric, (line -> 'delta' ->> 'excess_credit')::numeric,
        (line -> 'delta' ->> 'to_receipt_fee')::numeric, (line -> 'delta' ->> 'to_fees')::numeric,
        (line -> 'delta' ->> 'commission')::numeric, (line -> 'delta' ->> 'commission_vat')::numeric,
        (line -> 'delta' ->> 'to_client')::numeric, (line -> 'delta' ->> 'due_to_bf')::numeric,
        (n ->> 'capital_before')::numeric, (n ->> 'capital_after')::numeric,
        (n ->> 'commission_rate')::numeric, (n ->> 'vat_rate')::numeric,
        x.paid_to_client, 'allocated', 's20-correction', public.raptor_now(),
        (n ->> 'interest_before')::numeric, (n ->> 'interest_after')::numeric,
        (n ->> 'costs_before')::numeric, (n ->> 'costs_after')::numeric)
      returning id into v_alloc;
      update public.account_payments
         set approved_at = public.raptor_now(), approved_by = auth.uid(), allocated_on = public.raptor_today()
       where id = v_corr;
      v_posted := v_posted + 1;
    end if;
  end loop;

  if (f ->> 'capital_correction')::numeric <> 0 then
    update public.debtor_accounts
       set capital_outstanding = coalesce(capital_outstanding, 0) + (f ->> 'capital_correction')::numeric
     where id = r.account_id;
  end if;
  if (f ->> 'interest_correction')::numeric <> 0 or (f ->> 'recoverable_correction')::numeric <> 0 then
    select max(accrued_on + days) into v_covered from public.account_interest_accruals where account_id = r.account_id;
    insert into public.account_interest_accruals (account_id, accrued_on, days, opening_balance, daily_rate,
      amount_accrued, amount_recoverable, capitalised, source)
    values (r.account_id, coalesce(v_covered, (c ->> 'day')::date), 0, 0, 0,
      (f ->> 'interest_correction')::numeric, (f ->> 'recoverable_correction')::numeric, false, 'restatement');
  end if;

  update public.payment_restatements
     set status = 'posted', posted_at = public.raptor_now(), posted_by = auth.uid(), figures = f
   where id = r.id;
  insert into public.payment_restatement_events (restatement_id, at, by_id, action, detail)
  values (r.id, public.raptor_now(), auth.uid(), 'posted', jsonb_build_object('lines_posted', v_posted,
    'client_correction', f ->> 'client_correction', 'firm_correction', f ->> 'firm_correction',
    'interest_correction', f ->> 'interest_correction'));
  perform public.refresh_payover_runs();
  return f;
end $function$;
