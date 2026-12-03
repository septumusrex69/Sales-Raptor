-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- allocate_bank_line(p_line uuid, p_kind text, p_reason text, p_target uuid)
CREATE OR REPLACE FUNCTION public.allocate_bank_line(p_line uuid, p_kind text, p_reason text DEFAULT NULL::text, p_target uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_l public.bank_statement_lines%rowtype;
  v_amt numeric;
  v_why text := nullif(btrim(coalesce(p_reason, '')), '');
  v_desc text;
  v_entry uuid;
  v_out public.trust_payments_out%rowtype;
begin
  if not public.has_capability('finance.view') then
    raise exception 'The trust account is not yours to allocate.' using errcode = '42501';
  end if;
  select * into v_l from public.bank_statement_lines where id = p_line for update;
  if not found then raise exception 'That statement line no longer exists.' using errcode = 'P0002'; end if;
  if v_l.allocation_kind is not null or v_l.status in ('allocated', 'reconciled') then
    raise exception 'That line is already allocated.' using errcode = '22023';
  end if;
  v_amt := abs(v_l.amount);
  v_desc := coalesce(nullif(btrim(v_l.description), ''), 'statement line ' || to_char(v_l.txn_date, 'DD Mon YYYY'));

  if v_l.direction = 'debit' then
    if p_kind not in ('payover', 'refund', 'business_transfer', 'bank_charge', 'other') then
      raise exception 'Money out is a payover, a refund, a transfer to the business account, a bank charge or other.'
        using errcode = '22023';
    end if;
  elsif v_l.direction = 'credit' then
    if p_kind not in ('bank_interest', 'business_transfer_in', 'other') then
      raise exception 'Money in from a debtor is placed on their account; otherwise it is bank interest, a transfer from the business account, or other.'
        using errcode = '22023';
    end if;
  else
    raise exception 'A note on the statement moves no money and is not allocated.' using errcode = '22023';
  end if;
  if p_kind = 'other' and v_why is null then
    raise exception 'Say what it was -- "other" needs a reason.' using errcode = '22023';
  end if;

  if p_kind = 'payover' then
    if p_target is null then raise exception 'Choose the payover run it paid.' using errcode = '22023'; end if;
    -- The existing match: the run must be approved or sent and its net payover exactly this amount.
    -- Its trigger writes the client's ledger entry when the run is marked paid.
    perform public.reconcile_bank_debit(p_line, p_target);

  elsif p_kind = 'refund' then
    /* S20: CONFIRMING A REFUND OFF THE STATEMENT IS MARKING IT PAID -- payover.pay, like mark_refund_paid. The
       payover kind gets the same from reconcile_bank_debit. */
    if not public.has_capability('payover.pay') then
      raise exception 'Marking a refund paid needs Mark a payover or refund paid (payover.pay).' using errcode = '42501';
    end if;
    select * into v_out from public.trust_payments_out where id = p_target for update;
    if not found then raise exception 'Choose the refund it paid.' using errcode = '22023'; end if;
    /* Marked paid by hand and not yet on the statement is still this line's to confirm. */
    if v_out.bank_line_id is not null or v_out.cancelled_at is not null then
      raise exception 'That refund is already on the statement, or cancelled.' using errcode = '22023';
    end if;
    if round(v_out.amount, 2) <> round(v_amt, 2) then
      raise exception 'That refund is R % and this line is R %.', to_char(v_out.amount, 'FM999999990.00'),
        to_char(v_amt, 'FM999999990.00') using errcode = '22023';
    end if;
    -- Settling it fires trust_creditors_on_payment_out, which writes the debtor's entry.
    update public.trust_payments_out
       set paid_at = coalesce(paid_at, (v_l.txn_date::timestamp at time zone 'Africa/Johannesburg')),
           paid_reference = coalesce(paid_reference, v_desc), bank_line_id = p_line
     where id = p_target;
    select id into v_entry from public.trust_creditor_entries where payment_out_id = p_target
     order by entry_at desc limit 1;

  elsif p_kind = 'business_transfer' then
    if p_target is not null then
      -- A DRAWING ALREADY RECORDED on the Drawings screen, now found on the statement.
      select e.id into v_entry from public.trust_creditor_entries e
       where e.id = p_target and e.party = 'firm'
         and public.firm_entry_kind(e.reason) = 'drawing'
         and round(-e.amount, 2) = round(v_amt, 2)
         and not exists (select 1 from public.bank_statement_lines x where x.trust_entry_id = e.id);
      if v_entry is null then
        raise exception 'That drawing is not one of this amount, or is already on the statement.' using errcode = '22023';
      end if;
    else
      -- NOT RECORDED YET: the money has left, so it is written now. Not refused for want of
      -- earnings the way draw_from_trust is -- that refusal is for money about to move, and this
      -- has moved; a firm balance below nought then shows as the business owing the trust.
      insert into public.trust_creditor_entries (party, amount, reason, bank_line_id, created_by)
      values ('firm', -v_amt, 'Drawn to the business account - ' || coalesce(v_why, v_desc), p_line, auth.uid())
      returning id into v_entry;
    end if;

  elsif p_kind = 'bank_charge' then
    insert into public.trust_creditor_entries (party, amount, reason, bank_line_id, created_by)
    values ('firm', -v_amt, 'Bank charges - ' || v_desc, p_line, auth.uid())
    returning id into v_entry;

  elsif p_kind = 'bank_interest' then
    insert into public.trust_creditor_entries (party, amount, reason, bank_line_id, created_by)
    values ('firm', v_amt, 'Bank interest received - ' || v_desc, p_line, auth.uid())
    returning id into v_entry;

  elsif p_kind = 'business_transfer_in' then
    insert into public.trust_creditor_entries (party, amount, reason, bank_line_id, created_by)
    values ('firm', v_amt, 'Paid in from the business account - ' || coalesce(v_why, v_desc), p_line, auth.uid())
    returning id into v_entry;

  else -- other
    insert into public.trust_creditor_entries (party, amount, reason, bank_line_id, created_by)
    values ('unidentified', case when v_l.direction = 'debit' then -v_amt else v_amt end,
            case when v_l.direction = 'debit' then 'Paid out - ' else 'Received - ' end || v_why,
            p_line, auth.uid())
    returning id into v_entry;
  end if;

  update public.bank_statement_lines
     set allocation_kind = p_kind, allocation_reason = v_why, trust_entry_id = v_entry,
         allocated_at = public.raptor_now(), allocated_by = auth.uid(),
         status = case when p_kind = 'payover' then 'reconciled' else 'allocated' end
   where id = p_line;
  return v_entry;
end
$function$;
