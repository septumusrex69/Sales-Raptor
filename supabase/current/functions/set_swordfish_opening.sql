-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_swordfish_opening(p_account uuid, p_interest_left numeric, p_costs_left numeric, p_capital_left numeric, p_as_at date)
CREATE OR REPLACE FUNCTION public.set_swordfish_opening(p_account uuid, p_interest_left numeric, p_costs_left numeric, p_capital_left numeric, p_as_at date DEFAULT NULL::date)
 RETURNS TABLE(interest_taken numeric, costs_taken numeric, capital_before numeric, raptor_interest numeric, raptor_costs numeric, opening_on date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_day date := coalesce(p_as_at, public.raptor_today());
  b record;
  v_cap numeric;
begin
  if public.current_user_role() is distinct from 'Administrator' or not public.has_capability('finance.view') then
    raise exception 'Only an Administrator with the trust account sets an opening position.' using errcode = '42501';
  end if;
  if p_interest_left is null or p_costs_left is null or p_capital_left is null
     or p_interest_left < 0 or p_costs_left < 0 or p_capital_left < 0 then
    raise exception 'Say what is left of the interest, the fees and the capital; none of them below nought.' using errcode = '22023';
  end if;
  if v_day > public.raptor_today() then
    raise exception 'An opening position is as at a day that has happened.' using errcode = '22023';
  end if;
  select coalesce(capital_outstanding, capital_handed_over, 0) into v_cap
    from public.debtor_accounts where id = p_account for update;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  /* ONCE RAPTOR HAS SPLIT A PAYMENT ON IT, THE OPENING IS HISTORY: the split was worked on it, and a client may have
     been paid over on that split. */
  if exists (select 1 from public.payment_allocations a where a.account_id = p_account and a.status <> 'reversed') then
    raise exception 'Raptor has already split a payment on this account, so its opening position cannot be reset.' using errcode = '22023';
  end if;

  /* Measured from nought, so setting it twice gives the same answer. */
  update public.debtor_accounts set swordfish_interest_taken = 0, swordfish_costs_taken = 0, swordfish_receipt_fees = 0 where id = p_account;
  /* INTEREST UP TO THE OPENING DAY IS POSTED FIRST. An imported account's accruals already reach it and this does
     nothing; one brought across by hand has none, and left unposted its first payment would post the whole period on
     top of the opening figure. */
  perform public.accrue_interest_to(p_account, v_day, null);
  select * into b from public.engine_balances(p_account, null);

  update public.debtor_accounts
     set swordfish_interest_taken = round(b.interest - p_interest_left, 2),
         swordfish_costs_taken = round(b.costs - p_costs_left, 2),
         capital_outstanding = round(p_capital_left, 2),
         swordfish_opening_on = v_day
   where id = p_account;

  interest_taken := round(b.interest - p_interest_left, 2);
  costs_taken := round(b.costs - p_costs_left, 2);
  capital_before := v_cap;
  /* What Raptor's own arithmetic had owing, beside what Swordfish says: the difference is for the firm to look at. */
  raptor_interest := b.interest;
  raptor_costs := b.costs;
  opening_on := v_day;
  return next;
end $function$;
