-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reallocate_account(p_account_id uuid)
CREATE OR REPLACE FUNCTION public.reallocate_account(p_account_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cutover timestamptz;
  v_restored numeric := 0;
  v_count integer := 0;
  v_payment record;
  v_open text;
  v_settled text;
begin
  -- ADMINISTRATOR ONLY, AND THE GUARD IS THE FUNCTION'S OWN. This is security definer, so
  -- row-level security does not apply -- the policies on payover_runs are bypassed the moment
  -- somebody calls this. IS DISTINCT FROM, NOT <>: current_user_role() reads a row from
  -- profiles by auth.uid(), so an unauthenticated caller gets NULL, and `null <> 'Administrator'`
  -- is NULL rather than true -- a plain <> would let precisely the wrong caller through.
  /* S20 review: the capabilities that reach it (a reversal, a move, an approval), with finance -- not the role. */
  if not (public.has_capability('finance.view') and (public.has_capability('payment.reverse')
          or public.has_capability('payment.move') or public.has_capability('payment.approve'))) then
    raise exception 'Re-splitting an account needs the trust account and Reverse, Move or Approve a payment.' using errcode = '42501';
  end if;
  /* S20: an account with a posted correction is not replayed: the replay would split the payments again and
     keep the corrections, which is the correction twice. */
  if exists (select 1 from public.account_payments where account_id = p_account_id and source = 'correction') then
    raise exception 'This account carries a posted correction for a payment found late and is not re-split.' using errcode = '22023';
  end if;
  select finance_cutover_at into v_cutover from public.firm_settings limit 1;
  if v_cutover is null then return 0; end if;

  select coalesce(sum(a.to_capital), 0) into v_restored
    from public.payment_allocations a
    join public.account_payments p on p.id = a.payment_id
   where a.account_id = p_account_id
     and p.created_at >= v_cutover
     and not public.allocation_is_invoiced(a.payover_run_id);

  /* THE TRUST LEDGER IS APPEND-ONLY, SO WHAT A RE-SPLIT UNDOES IS WRITTEN AS ITS OPPOSITE.
     Every entry the outgoing allocations made is answered by an equal and opposite one, then
     the replay writes the new split. Before this the removal hit the ledger's link to the
     allocation and every reversal of an un-invoiced payment failed (found 8 Oct). */
  insert into public.trust_creditor_entries (party, company_id, account_id, amount, reason, payment_id, allocation_id)
  select e.party, e.company_id, e.account_id, -e.amount,
         case when p.reversed_at is not null then 'Payment reversed: ' else 'Re-split: ' end || e.reason,
         e.payment_id, e.allocation_id
    from public.trust_creditor_entries e
    join public.payment_allocations a on a.id = e.allocation_id
    join public.account_payments p on p.id = a.payment_id
   where a.account_id = p_account_id
     and p.created_at >= v_cutover
     and not public.allocation_is_invoiced(a.payover_run_id);

  /* WHICH OF THESE WERE SPLIT WHILE THE ACCOUNT WAS OPEN, AND WHICH AS A SETTLEMENT -- noted before they are removed,
     so the replay below splits each the way it was split (finance review, 30 Nov; allocate_payment and
     settlement_for_payment read these). Local to this transaction. */
  select coalesce(string_agg(a.payment_id::text, ',') filter (where a.engine_version is distinct from 'v2-closed-credit'), ''),
         coalesce(string_agg(a.payment_id::text, ',') filter (where a.engine_version = 'v2-settlement'), '')
    into v_open, v_settled
    from public.payment_allocations a
    join public.account_payments p on p.id = a.payment_id
   where a.account_id = p_account_id
     and p.created_at >= v_cutover
     and a.status <> 'reversed'
     and not public.allocation_is_invoiced(a.payover_run_id);
  perform set_config('raptor.replay_open', v_open, true);
  perform set_config('raptor.replay_settlement', v_settled, true);

  delete from public.payment_allocations a
   using public.account_payments p
   where a.payment_id = p.id
     and a.account_id = p_account_id
     and p.created_at >= v_cutover
     and not public.allocation_is_invoiced(a.payover_run_id);

  /* THE ENGINE'S OWN RECEIPT FEES GO WITH THEM, so the replay charges them again rather than
     charging them twice -- and only for the payments the loop below actually replays. A reversed
     payment is not replayed, so its fee stays on the ledger as the cancelled line the reversal
     wrote; an invoiced one is not replayed either, so its fee stays as the charge the client was
     already paid over on. */
  delete from public.account_fees f
   using public.account_payments p
   where f.payment_id = p.id
     and f.account_id = p_account_id
     and f.annexure_item = '9'
     and f.source = 'raptor'
     and p.created_at >= v_cutover
     and p.reversed_at is null
     and not public.payment_is_invoiced(p.id);

  update public.debtor_accounts
     set capital_outstanding = coalesce(capital_outstanding, 0) + v_restored
   where id = p_account_id;

  for v_payment in
    select p.id from public.account_payments p
     where p.account_id = p_account_id
       and p.created_at >= v_cutover
       and not p.is_demo
       and p.reversed_at is null
       and not public.payment_is_invoiced(p.id)
     order by p.created_at, p.id
  loop
    perform public.allocate_payment(v_payment.id);
    v_count := v_count + 1;
  end loop;
  perform set_config('raptor.replay_open', '', true);
  perform set_config('raptor.replay_settlement', '', true);

  return v_count;
end $function$;
