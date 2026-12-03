-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_swordfish_opening_taken(p_account uuid, p_interest_taken numeric, p_fees_taken numeric, p_capital_paid numeric, p_as_at date)
CREATE OR REPLACE FUNCTION public.set_swordfish_opening_taken(p_account uuid, p_interest_taken numeric, p_fees_taken numeric, p_capital_paid numeric, p_as_at date DEFAULT NULL::date)
 RETURNS TABLE(interest_left numeric, fees_left numeric, capital_left numeric, receipt_fees numeric, swordfish_payments integer, swordfish_paid numeric, opening_on date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_day date := coalesce(p_as_at, public.raptor_today());
  v_a public.debtor_accounts%rowtype;
  v_vat numeric;
  v_rf numeric;
  v_n integer;
  v_paid numeric;
  b record;
  v_interest_had numeric;
  v_fees_had numeric;
begin
  if public.current_user_role() is distinct from 'Administrator' or not public.has_capability('finance.view') then
    raise exception 'Only an Administrator with the trust account sets an opening position.' using errcode = '42501';
  end if;
  if p_interest_taken is null or p_fees_taken is null or p_capital_paid is null
     or p_interest_taken < 0 or p_fees_taken < 0 or p_capital_paid < 0 then
    raise exception 'Say what Swordfish took in interest and in fees, and what went to the client; none of them below nought.' using errcode = '22023';
  end if;
  if v_day > public.raptor_today() then
    raise exception 'An opening position is as at a day that has happened.' using errcode = '22023';
  end if;
  select * into v_a from public.debtor_accounts where id = p_account for update;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.payment_allocations a where a.account_id = p_account and a.status <> 'reversed') then
    raise exception 'Raptor has already split a payment on this account, so its opening position cannot be reset.' using errcode = '22023';
  end if;
  if p_capital_paid > coalesce(v_a.capital_handed_over, 0) + 0.005 then
    raise exception 'R % went to the client and only R % of capital was handed over. Look at this account before it is opened.',
      to_char(p_capital_paid, 'FM999999990.00'), to_char(coalesce(v_a.capital_handed_over, 0), 'FM999999990.00') using errcode = '22023';
  end if;

  select coalesce(vat_rate, 0.15) into v_vat from public.firm_settings limit 1;
  /* THE RECEIPT FEES SWORDFISH CHARGED, priced as account_movements prices them: what Swordfish recorded where the
     import has it, item 9 on the payment's own day otherwise. */
  select count(*)::integer, coalesce(sum(p.amount), 0),
         coalesce(sum(case when p.receipt_fee_legacy is not null then round(p.receipt_fee_legacy * (1 + coalesce(v_vat, 0.15)), 2)
                           else public.receipt_fee_incl_vat(p.amount, (p.received_at at time zone 'Africa/Johannesburg')::date) end), 0)
    into v_n, v_paid, v_rf
    from public.account_payments p
   where p.account_id = p_account and p.paid_over_in_swordfish
     and p.reversed_at is null and p.rejected_at is null and not p.is_demo
     and (p.received_at at time zone 'Africa/Johannesburg')::date <= v_day;

  /* Interest up to the opening day is posted first, as set_swordfish_opening does and for its reason. */
  perform public.accrue_interest_to(p_account, v_day, null);

  /* SWORDFISH CANNOT HAVE TAKEN MORE THAN THE ACCOUNT EVER HAD ON IT (3 Dec). Where it says it did, Swordfish's
     interest or fees and Raptor's record of the account disagree -- and opened anyway, the interest left would be
     below nought, which the split reads as nought: the difference would simply vanish from what the debtor owes.
     Imported history is the firm's to correct, case by case (CLAUDE.md), so the account is refused with both
     figures and a person looks. */
  select coalesce(sum(a.amount_recoverable), 0) into v_interest_had
    from public.account_interest_accruals a where a.account_id = p_account;
  if p_interest_taken > v_interest_had + 0.005 then
    raise exception 'Swordfish took R % in interest and Raptor has R % of interest on this account up to %. Look at the interest before it is opened.',
      to_char(p_interest_taken, 'FM999999990.00'), to_char(v_interest_had, 'FM999999990.00'), to_char(v_day, 'DD Mon YYYY')
      using errcode = '22023';
  end if;
  select coalesce(sum(f.amount_excl_vat + coalesce(f.vat_amount, 0)), 0) + coalesce(v_rf, 0) into v_fees_had
    from public.account_fees f
   where f.account_id = p_account and public.fee_stands(f.cancelled_at, f.legacy_name) and f.billed is not false;
  if p_fees_taken > v_fees_had + 0.005 then
    raise exception 'Swordfish took R % in fees and Raptor has R % of fees on this account, receipt fees included. Look at the fees before it is opened.',
      to_char(p_fees_taken, 'FM999999990.00'), to_char(v_fees_had, 'FM999999990.00') using errcode = '22023';
  end if;
  update public.debtor_accounts
     set swordfish_interest_taken = round(p_interest_taken, 2),
         swordfish_costs_taken = round(p_fees_taken, 2),
         swordfish_receipt_fees = round(v_rf, 2),
         capital_outstanding = greatest(round(coalesce(capital_handed_over, 0) - p_capital_paid, 2), 0),
         swordfish_opening_on = v_day
   where id = p_account;

  select * into b from public.engine_balances(p_account, null);
  interest_left := b.interest; fees_left := b.costs; capital_left := b.capital;
  receipt_fees := round(v_rf, 2); swordfish_payments := v_n; swordfish_paid := v_paid; opening_on := v_day;
  return next;
end $function$;
