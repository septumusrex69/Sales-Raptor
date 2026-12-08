-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- preview_allocation(p_account uuid, p_amount numeric, p_paid_to_client boolean, p_as_at date, p_exclude_payment uuid)
CREATE OR REPLACE FUNCTION public.preview_allocation(p_account uuid, p_amount numeric, p_paid_to_client boolean DEFAULT false, p_as_at date DEFAULT NULL::date, p_exclude_payment uuid DEFAULT NULL::uuid)
 RETURNS TABLE(receipt_fee_excl numeric, receipt_fee_vat numeric, to_interest numeric, to_costs numeric, to_capital numeric, excess_credit numeric, commission numeric, commission_vat numeric, to_client numeric, due_to_bf numeric, bf_takes numeric, interest_before numeric, costs_before numeric, capital_before numeric, interest_after numeric, costs_after numeric, capital_after numeric, has_rate boolean, interest_open numeric, interest_open_from date, interest_total numeric, interest_cant numeric, interest_retained numeric, rf_total numeric, rf_cant numeric, rf_retained numeric, to_receipt_fees numeric, fees_total numeric, fees_cant numeric, fees_retained numeric, to_fees numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_vat numeric; v_fee_rate numeric; v_fee_cap numeric;
  b record; s record; o record; k record;
  v_rate numeric; v_bands jsonb; v_mandate timestamptz; v_cumulative numeric := 0;
  v_company uuid;
  v_day date := coalesce(p_as_at, public.raptor_today());
  v_interest numeric;
  v_accrued numeric; v_recoverable numeric;
  v_costs_taken numeric;
begin
  if not (public.has_capability('finance.view') or public.has_capability('settlement.approve')) then
    raise exception 'Trust is for people with finance access.' using errcode = '42501';
  end if;
  select vat_rate into v_vat from public.firm_settings limit 1;
  select rate, cap_excl_vat into v_fee_rate, v_fee_cap
    from public.annexure_b_tariffs
   where item = '9' and v_day >= effective_from
     and (effective_to is null or v_day <= effective_to)
   order by effective_from desc limit 1;
  if v_fee_rate is null then return; end if;

  if exists (select 1 from public.debtor_accounts d where d.id = p_account
               and ((d.ended_as is not null and v_day >= d.ended_on)
                    or (d.ended_as is null and not exists (select 1 from public.account_payments x where x.id = p_exclude_payment and x.source = 'swordfish') and (coalesce(d.write_off_reason, '') <> ''
                                                or d.status ~* '^(written.off|closed)')))) then
    select * into b from public.engine_balances(p_account, p_exclude_payment, 0);
    receipt_fee_excl := 0; receipt_fee_vat := 0; to_interest := 0; to_costs := 0; to_capital := 0;
    excess_credit := greatest(coalesce(p_amount, 0), 0);
    commission := 0; commission_vat := 0; to_client := 0; due_to_bf := 0; bf_takes := 0;
    interest_before := b.interest; costs_before := b.costs; capital_before := b.capital;
    interest_after := b.interest; costs_after := b.costs; capital_after := b.capital;
    has_rate := true; interest_open := 0; interest_open_from := null;
    interest_total := 0; interest_cant := 0; interest_retained := 0;
    rf_total := 0; rf_cant := 0; rf_retained := 0; to_receipt_fees := 0;
    fees_total := 0; fees_cant := 0; fees_retained := 0; to_fees := 0;
    return next;
    return;
  end if;

  select * into o from public.open_interest(p_account, v_day, p_exclude_payment);
  interest_open := coalesce(o.recoverable, 0);
  interest_open_from := o.from_day;

  select * into b from public.engine_balances(p_account, p_exclude_payment, interest_open);
  v_interest := b.interest + interest_open;

  select * into s from public.payment_split(p_account, v_day, p_exclude_payment, 
    greatest(coalesce(p_amount, 0), 0), v_interest, b.costs, b.capital, v_vat, v_fee_rate, v_fee_cap, interest_open);

  select coalesce(sum(ia.amount_accrued), 0), coalesce(sum(ia.amount_recoverable), 0)
    into v_accrued, v_recoverable
    from public.account_interest_accruals ia where ia.account_id = p_account;
  v_accrued := v_accrued + coalesce(o.accrued, 0);
  v_recoverable := v_recoverable + coalesce(o.recoverable, 0);
  interest_total := v_accrued;
  interest_cant := greatest(v_accrued - v_recoverable, 0);
  select coalesce(sum(a.to_interest), 0) into interest_retained
    from public.payment_allocations a
   where a.account_id = p_account and a.status <> 'reversed'
     and (p_exclude_payment is null or a.payment_id is distinct from p_exclude_payment);

  select coalesce(sum(a.to_costs), 0) into v_costs_taken
    from public.payment_allocations a
   where a.account_id = p_account and a.status <> 'reversed'
     and (p_exclude_payment is null or a.payment_id is distinct from p_exclude_payment);
  /* What Swordfish took before the cut-over counts as taken, as in allocate_payment (Raptor H22). */
  select interest_retained + coalesce(d.swordfish_interest_taken, 0),
         v_costs_taken + greatest(coalesce(d.swordfish_costs_taken, 0) - coalesce(d.swordfish_receipt_fees, 0), 0)
    into interest_retained, v_costs_taken
    from public.debtor_accounts d where d.id = p_account;

  select * into k from public.fee_split(
    p_account, p_exclude_payment, s.fee_full_excl + s.fee_full_vat, v_day, v_costs_taken, s.to_costs,
    interest_open);
  rf_total := k.rf_total; rf_cant := k.rf_cant; rf_retained := k.rf_retained;
  to_receipt_fees := k.to_receipt_fees;
  fees_total := k.fees_total; fees_cant := k.fees_cant; fees_retained := k.fees_retained;
  to_fees := k.to_fees;

  select d.company_id into v_company from public.debtor_accounts d where d.id = p_account;
  v_rate := public.account_commission_rate(p_account);
  v_bands := null;

  if v_bands is not null then
    select coalesce(sum(a.to_capital), 0) into v_cumulative
      from public.payment_allocations a
      join public.debtor_accounts d on d.id = a.account_id
     where d.company_id = v_company and a.status <> 'reversed'
       and (v_mandate is null or a.computed_at >= v_mandate);
  end if;

  commission := public.finance_commission(s.to_capital, v_rate, v_bands, v_cumulative);
  has_rate := commission is not null;
  if commission is null then commission := 0; end if;
  commission_vat := round(commission * v_vat, 2);

  receipt_fee_excl := s.fee_excl;
  receipt_fee_vat := s.fee_vat;
  to_interest := s.to_interest;
  to_costs := s.to_costs;
  to_capital := s.to_capital;
  excess_credit := s.excess;

  if p_paid_to_client then
    to_client := 0;
    due_to_bf := s.to_interest + s.to_costs + commission;
  else
    to_client := s.to_capital - commission - commission_vat;
    due_to_bf := 0;
  end if;
  bf_takes := s.to_interest + s.to_costs + commission;

  interest_before := v_interest; costs_before := b.costs; capital_before := b.capital;
  interest_after := v_interest - s.to_interest;
  costs_after := b.costs + s.fee_excl + s.fee_vat - s.to_costs;
  capital_after := b.capital - s.to_capital;
  return next;
end $function$;
