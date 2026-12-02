-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- dispose_excess_credit(p_allocation uuid, p_disposal text, p_reason text, p_payable_to text, p_move_to uuid)
CREATE OR REPLACE FUNCTION public.dispose_excess_credit(p_allocation uuid, p_disposal text, p_reason text, p_payable_to text DEFAULT NULL::text, p_move_to uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.payment_allocations%rowtype;
  v_status text;
  v_out uuid;
  v_months integer;
  v_why text := nullif(btrim(coalesce(p_reason, '')), '');
  v_until date;
  v_company uuid;
  v_from_case text;
  v_to_case text;
  v_received timestamptz;
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to decide what happens to an overpayment.' using errcode = '42501';
  end if;
  if v_why is null then
    raise exception 'Say why it is going that way.' using errcode = '22023';
  end if;

  /* HELD WHILE IT IS CHECKED AND WRITTEN (Raptor H22, finance review). Read without a lock, two people pressing at the
     same moment both passed the check below and both wrote: two refunds, or two moved payments, of one overpayment. */
  select * into v_a from public.payment_allocations where id = p_allocation for update;
  if not found then raise exception 'That allocation no longer exists.' using errcode = 'P0002'; end if;
  if coalesce(v_a.excess_credit, 0) <= 0 then
    raise exception 'There is no overpayment on that receipt to decide about.' using errcode = '22023';
  end if;
  if v_a.excess_disposal is not null then
    raise exception 'That overpayment has already been dealt with.' using errcode = '22023';
  end if;

  if v_a.payover_run_id is not null then
    select status into v_status from public.payover_runs where id = v_a.payover_run_id;
    if not public.payover_run_is_open(coalesce(v_status, 'paid')) then
      raise exception 'That receipt is on a payover that has gone out. The credit belongs in the next run.'
        using errcode = '22023';
    end if;
  end if;

  if p_disposal = 'refund' then
    if nullif(btrim(coalesce(p_payable_to, '')), '') is null then
      raise exception 'Say who the refund is payable to.' using errcode = '22023';
    end if;
    insert into public.trust_payments_out (
      account_id, kind, amount, payable_to, reason, instructed_by)
    values (v_a.account_id, 'refund', v_a.excess_credit, btrim(p_payable_to), v_why, auth.uid())
    returning id into v_out;

  elsif p_disposal = 'moved' then
    if p_move_to is null then
      raise exception 'Say which account it moves to.' using errcode = '22023';
    end if;
    if p_move_to = v_a.account_id then
      raise exception 'That is the account it is already on.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.debtor_accounts where id = p_move_to) then
      raise exception 'That account no longer exists.' using errcode = '22023';
    end if;

  elsif p_disposal = 'parked' then
    /*
     * PARKED IS A DECISION TO WAIT, NOT A DECISION ABOUT THE MONEY.
     *
     * The firm, on the small ones: "who are we going to pay five rand to? We're going to give the
     * guy a call, and the costs are going to be already more than 20 rand." Refunding a sum smaller
     * than the phone call costs more than it returns -- but the money is still the DEBTOR'S until
     * somebody says otherwise, so nothing moves in the trust ledger here. It simply stops holding
     * the payover run and gets a date to come back on.
     */
    select coalesce(parked_credit_months, 6) into v_months from public.firm_settings limit 1;
    v_until := public.raptor_today() + (coalesce(v_months, 6) || ' months')::interval;

  elsif p_disposal <> 'released' then
    raise exception 'An overpayment is refunded, moved to another account, released to the client, or parked.'
      using errcode = '22023';
  end if;

  update public.payment_allocations
     set excess_disposal = p_disposal,
         excess_decided_at = public.raptor_now(),
         excess_decided_by = auth.uid(),
         excess_moved_to = case when p_disposal = 'moved' then p_move_to end,
         excess_parked_until = v_until,
         excess_payment_out_id = v_out
   where id = p_allocation;

  /*
   * A MOVE MOVES THE MONEY. It used to record where it should go and do nothing else: the credit
   * stayed on the first account and nothing reached the second. The firm, 8 Oct: "If it's being
   * moved to another account, then that will be allocated." So: the credit comes off the first
   * account in the trust ledger, and lands on the second as an approved payment that the engine
   * splits there like any other -- interest, costs, capital, commission. It is not new money: no
   * second receipt fee (the firm's ruling) and no collection total counts it twice. Dated as the
   * debtor paid it; the trust total does not move, because the money never left the bank.
   */
  if p_disposal = 'moved' then
    select d.company_id, d.case_number into v_company, v_from_case
      from public.debtor_accounts d where d.id = v_a.account_id;
    select d.case_number into v_to_case from public.debtor_accounts d where d.id = p_move_to;
    select p.received_at into v_received from public.account_payments p where p.id = v_a.payment_id;
    insert into public.trust_creditor_entries (
      party, company_id, account_id, amount, reason, payment_id, allocation_id)
    values ('debtor', v_company, v_a.account_id, -v_a.excess_credit,
      'Overpayment moved to ' || coalesce(v_to_case, 'another of the debtor''s accounts'),
      v_a.payment_id, v_a.id);
    insert into public.account_payments (
      account_id, received_at, amount, method, reference, source, details, created_by,
      approved_at, approved_by, allocated_on, moved_from_allocation_id
    ) values (
      p_move_to, coalesce(v_received, public.raptor_now()), v_a.excess_credit, 'Moved overpayment', v_from_case,
      'moved', 'Overpayment moved from ' || coalesce(v_from_case, 'another account') || ': ' || v_why,
      auth.uid(), public.raptor_now(), auth.uid(), public.raptor_today(), v_a.id
    );
  end if;

  if v_a.payover_run_id is not null then
    perform public.recompute_payover_run(v_a.payover_run_id);
  end if;
  return v_out;
end $function$;
