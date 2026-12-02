-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- engine_balances(p_account uuid, p_exclude_payment uuid)
CREATE OR REPLACE FUNCTION public.engine_balances(p_account uuid, p_exclude_payment uuid)
 RETURNS TABLE(interest numeric, costs numeric, capital numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  /* NOTHING PENDING. allocate_payment posts the open period BEFORE it asks, so by the time it gets
     here the accrual is a real row and the ceiling already counts it. Only the dry run has
     interest in hand that the ledger has not seen. */
  select * from public.engine_balances(p_account, p_exclude_payment, 0);
$function$;

-- engine_balances(p_account uuid, p_exclude_payment uuid, p_interest_pending numeric)
CREATE OR REPLACE FUNCTION public.engine_balances(p_account uuid, p_exclude_payment uuid, p_interest_pending numeric)
 RETURNS TABLE(interest numeric, costs numeric, capital numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_acct public.debtor_accounts%rowtype;
begin
  select * into v_acct from public.debtor_accounts where id = p_account;
  if not found then
    interest := 0; costs := 0; capital := 0; return next; return;
  end if;

  /* Interest is `amount_recoverable`, not `amount_accrued`: interest the in duplum ceiling put out
     of reach was never ours to take, and half A must not pretend otherwise. */
  select coalesce(sum(amount_recoverable), 0) into interest
    from public.account_interest_accruals where account_id = p_account;
  select interest - coalesce(sum(a.to_interest), 0) into interest
    from public.payment_allocations a
   where a.account_id = p_account
     and (p_exclude_payment is null or a.payment_id <> p_exclude_payment)
     and a.status <> 'reversed';
  /* AND WHAT SWORDFISH HAD ALREADY TAKEN (Raptor H22). A payment Swordfish paid over has no allocation here, so
     nothing above knows it happened: the account opened owing every rand of interest it ever earned. The opening
     position (set_swordfish_opening) records what Swordfish took; nought on every account Raptor opened itself. */
  interest := interest - coalesce(v_acct.swordfish_interest_taken, 0);

  /* Costs INCLUDING VAT -- the firm's decision 1 -- with fees raised above the items 1-7 ceiling
     (billed = false) left out, because those may not be recovered, and cancelled fees left out
     through fee_stands, which keeps the one exception the firm named. */
  select coalesce(sum(f.amount_excl_vat + coalesce(f.vat_amount, 0)), 0) into costs
    from public.account_fees f
   where f.account_id = p_account
     and public.fee_stands(f.cancelled_at, f.legacy_name)
     and f.billed is not false
     and (p_exclude_payment is null or coalesce(f.payment_id, '00000000-0000-0000-0000-000000000000'::uuid) <> p_exclude_payment);

  /*
   * AND IN DUPLUM TAKES THEM DOWN TO WHAT INTEREST LEAVES -- see in_duplum_cost_room, which is the
   * one place that decides it.
   *
   * `p_interest_pending` IS INTEREST THAT HAS NOT BEEN POSTED YET AND IS ABOUT TO BE, and without
   * it the dry run breached the ceiling. in_duplum_cost_room counts POSTED accruals, so on an
   * account at its ceiling preview_allocation -- which asks for the open period and does not write
   * it -- was handed the whole ceiling for costs AND then added the open interest on top of it.
   * RRC00005 showed the firm R380,00 of fees available where the posting would allow R374,38, the
   * difference being exactly the R5,62 of interest the approval was about to post. Found by
   * probing a real approval against its own preview, in a transaction that rolled back.
   *
   * CLIPPED BEFORE THE ALLOCATIONS ARE NETTED OFF, so an account that has already had costs taken
   * is measured against the same ceiling as one that has not.
   */
  /* AND THE RECEIPT FEES SWORDFISH CHARGED (Raptor H22, 2 Dec). A payment Swordfish took has no item 9 row here, so
     its receipt fee was in nobody's sum -- while "Legal Fee Retained" in Swordfish's payover report, which is what
     swordfish_costs_taken holds, includes the receipt fees it collected. Charged on one side and not the other, the
     fees left came out short by every receipt fee Swordfish ever took. Added BEFORE the ceiling, like any fee. */
  costs := costs + coalesce(v_acct.swordfish_receipt_fees, 0);
  costs := least(costs, public.in_duplum_cost_room(p_account, p_interest_pending));

  select costs - coalesce(sum(a.to_costs), 0) into costs
    from public.payment_allocations a
   where a.account_id = p_account
     and (p_exclude_payment is null or a.payment_id <> p_exclude_payment)
     and a.status <> 'reversed';
  /* An account that has already been paid more costs than the ceiling now allows owes no more of
     them; it must never read as a negative and pull the split the other way. */
  /* Less what Swordfish had taken of them, on the same footing as an allocation (Raptor H22, above). */
  costs := costs - coalesce(v_acct.swordfish_costs_taken, 0);
  costs := greatest(0, costs);

  capital := greatest(coalesce(v_acct.capital_outstanding, v_acct.capital_handed_over, 0), 0);
  return next;
end $function$;
