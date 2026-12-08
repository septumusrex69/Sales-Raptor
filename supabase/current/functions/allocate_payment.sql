-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- allocate_payment(p_payment_id uuid)
CREATE OR REPLACE FUNCTION public.allocate_payment(p_payment_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pay public.account_payments%rowtype;
  v_acct public.debtor_accounts%rowtype;
  v_cutover timestamptz;
  v_vat numeric;
  v_fee_rate numeric;
  v_fee_cap numeric;
  v_tariff_from date;
  b record;
  o record;
  k record;
  v_rate numeric;
  v_bands jsonb;
  v_cumulative numeric;
  v_mandate timestamptz;
  s record;
  v_commission numeric;
  v_commission_vat numeric;
  v_status text := 'allocated';
  v_to_client numeric;
  v_due_to_bf numeric;
  v_id uuid;
  v_day date;
  v_accrued numeric;
  v_recoverable numeric;
  v_interest_retained numeric;
  v_costs_taken numeric;
  v_replay_open boolean;
begin
  select * into v_pay from public.account_payments where id = p_payment_id;
  if not found then return null; end if;
  if v_pay.paid_over_in_swordfish then return null; end if;
  if v_pay.is_demo or v_pay.reversed_at is not null then return null; end if;
  if v_pay.approved_at is null then return null; end if;

  select vat_rate, finance_cutover_at into v_vat, v_cutover from public.firm_settings limit 1;
  if v_cutover is null or v_pay.created_at < v_cutover then return null; end if;

  select * into v_acct from public.debtor_accounts where id = v_pay.account_id;
  if not found then return null; end if;

  /* A PAYMENT THAT WAS SPLIT WHILE THE ACCOUNT WAS OPEN IS SPLIT THE SAME WAY WHEN IT IS REPLAYED (finance review,
     30 Nov). settle_account dates the close today, and "received on or after the close" is true of the very payment
     that paid the account up -- so reversing any other payment (which replays the rest) turned it into the debtor's
     credit: nothing to capital, nothing to the client. reallocate_account names the payments it is replaying that
     were split as open; no clock is compared, because staging's clock is not the server's. */
  v_replay_open := p_payment_id::text = any(string_to_array(
    coalesce(current_setting('raptor.replay_open', true), ''), ','));
  if not v_replay_open and ((v_acct.ended_as is not null
        and ((v_pay.received_at at time zone 'Africa/Johannesburg')::date >= v_acct.ended_on or v_pay.hold_as_credit))
     or (v_acct.ended_as is null and v_pay.source is distinct from 'swordfish' and (coalesce(v_acct.write_off_reason, '') <> ''
                                      or v_acct.status ~* '^(written.off|closed)'))) then
    select * into b from public.engine_balances(v_acct.id, p_payment_id);
    insert into public.payment_allocations (
      payment_id, account_id, payment_amount, half_a,
      receipt_fee_excl, receipt_fee_vat,
      to_interest, to_costs, to_capital, excess_credit,
      to_receipt_fee, to_fees,
      commission, commission_vat, to_client, due_to_bf,
      capital_before, capital_after, commission_rate, vat_rate,
      paid_to_client, status, engine_version, computed_at, excess_disposal,
      interest_before, interest_after, costs_before, costs_after
    ) values (
      p_payment_id, v_acct.id, v_pay.amount, 0,
      0, 0,
      0, 0, 0, v_pay.amount,
      0, 0,
      0, 0, 0, 0,
      b.capital, b.capital, null, v_vat,
      v_pay.paid_to_client, 'allocated', 'v2-closed-credit', public.raptor_now(),
      case when v_pay.paid_to_client then 'with_client' end,
      b.interest, b.interest, b.costs, b.costs
    ) returning id into v_id;
    return v_id;
  end if;

  v_day := (v_pay.received_at at time zone 'Africa/Johannesburg')::date;

  select rate, cap_excl_vat, effective_from into v_fee_rate, v_fee_cap, v_tariff_from
    from public.annexure_b_tariffs
   where item = '9'
     /* THE FIRM'S DAY, NOT THE SERVER'S (finance review, 30 Nov). A payment captured by hand is stored at midnight
        in Johannesburg, which is 22:00 the day before in UTC -- so `received_at::date` priced a payment dated on the
        first day of a new tariff on the old one. */
     and v_day >= effective_from
     and (effective_to is null or v_day <= effective_to)
   order by effective_from desc limit 1;
  if v_fee_rate is null then
    raise exception 'No Annexure B item 9 tariff covers %', v_day;
  end if;
  if v_pay.moved_from_allocation_id is not null then v_fee_rate := 0; end if;

  perform public.accrue_interest_to(v_acct.id, v_day, p_payment_id);

  select * into b from public.engine_balances(v_acct.id, p_payment_id);

  select * into s from public.payment_split(v_acct.id, v_day, p_payment_id, 
    v_pay.amount, b.interest, b.costs, b.capital, v_vat, v_fee_rate, v_fee_cap);

  if v_fee_rate > 0 then
  insert into public.account_fees (
    account_id, annexure_item, tariff_effective_from, description,
    amount_excl_vat, vat_rate, vat_amount, counts_toward_fee_cap,
    incurred_at, source, payment_id, billed, action_code
  ) values (
    v_acct.id, '9', v_tariff_from, 'Receipt of instalment',
    s.fee_full_excl, v_vat * 100, s.fee_full_vat, false,
    v_pay.received_at, 'raptor', p_payment_id, true, 'receipt'
  ) on conflict do nothing;
  end if;

  select * into o from public.open_interest(v_acct.id, v_day, p_payment_id);
  select coalesce(sum(ia.amount_accrued), 0), coalesce(sum(ia.amount_recoverable), 0)
    into v_accrued, v_recoverable
    from public.account_interest_accruals ia where ia.account_id = v_acct.id;
  v_accrued := v_accrued + coalesce(o.accrued, 0);
  v_recoverable := v_recoverable + coalesce(o.recoverable, 0);

  select coalesce(sum(a.to_interest), 0), coalesce(sum(a.to_costs), 0)
    into v_interest_retained, v_costs_taken
    from public.payment_allocations a
   where a.account_id = v_acct.id and a.status <> 'reversed'
     and a.payment_id is distinct from p_payment_id;
  /* What Swordfish took before the cut-over counts as taken (Raptor H22): fee_split settles the oldest fees with it,
     as it does with what earlier Raptor payments took. */
  v_interest_retained := v_interest_retained + coalesce(v_acct.swordfish_interest_taken, 0);
  /* ...less the receipt fees Swordfish charged, which are no row fee_split can settle: what is left is what its
     collections paid off the fees that ARE rows. */
  v_costs_taken := v_costs_taken
    + greatest(coalesce(v_acct.swordfish_costs_taken, 0) - coalesce(v_acct.swordfish_receipt_fees, 0), 0);

  select * into k from public.fee_split(
    v_acct.id, p_payment_id, s.fee_full_excl + s.fee_full_vat, v_day, v_costs_taken, s.to_costs, 0);

  v_rate := public.account_commission_rate(v_acct.id);
  v_bands := null;

  v_cumulative := 0;
  if v_bands is not null then
    select coalesce(sum(a.to_capital), 0) into v_cumulative
      from public.payment_allocations a
      join public.debtor_accounts d on d.id = a.account_id
     where d.company_id = v_acct.company_id
       and a.status <> 'reversed'
       and a.payment_id <> p_payment_id
       and (v_mandate is null or a.computed_at >= v_mandate);
  end if;

  v_commission := public.finance_commission(s.to_capital, v_rate, v_bands, v_cumulative);

  if v_commission is null then
    v_status := 'needs_rate';
    v_commission := 0;
  end if;
  v_commission_vat := round(v_commission * v_vat, 2);

  if v_pay.paid_to_client then
    v_to_client := 0;
    v_due_to_bf := s.to_interest + s.to_costs + v_commission;
  else
    v_to_client := s.to_capital - v_commission - v_commission_vat;
    v_due_to_bf := 0;
  end if;

  insert into public.payment_allocations (
    payment_id, account_id, payment_amount, half_a,
    receipt_fee_excl, receipt_fee_vat,
    to_interest, to_costs, to_capital, excess_credit,
    to_receipt_fee, to_fees,
    commission, commission_vat, to_client, due_to_bf,
    capital_before, capital_after, commission_rate, vat_rate,
    paid_to_client, status, engine_version, computed_at, excess_disposal,
    interest_total, interest_cant, interest_retained, interest_before, interest_after,
    rf_total, rf_cant, rf_retained,
    fees_total, fees_cant, fees_retained,
    costs_before, costs_after
  ) values (
    p_payment_id, v_acct.id, v_pay.amount, s.half_a,
    s.fee_excl, s.fee_vat,
    s.to_interest, s.to_costs, s.to_capital, s.excess,
    k.to_receipt_fees, k.to_fees,
    v_commission, v_commission_vat, v_to_client, v_due_to_bf,
    b.capital, b.capital - s.to_capital, v_rate, v_vat,
    v_pay.paid_to_client, v_status, case when s.settlement is not null then 'v2-settlement' else 'v2-5050-split' end, public.raptor_now(),
    case when v_pay.paid_to_client and s.excess > 0 then 'with_client' end,
    v_accrued, greatest(v_accrued - v_recoverable, 0), v_interest_retained,
    b.interest, b.interest - s.to_interest,
    k.rf_total, k.rf_cant, k.rf_retained,
    k.fees_total, k.fees_cant, k.fees_retained,
    b.costs, b.costs + s.fee_excl + s.fee_vat - s.to_costs
  ) returning id into v_id;

  update public.debtor_accounts
     set capital_outstanding = greatest(b.capital - s.to_capital, 0),
         last_payment_at = greatest(coalesce(last_payment_at, v_pay.received_at), v_pay.received_at)
   where id = v_acct.id;

  return v_id;
end $function$;
