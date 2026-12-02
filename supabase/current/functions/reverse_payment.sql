-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reverse_payment(p_payment uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.reverse_payment(p_payment uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_pay public.account_payments%rowtype;
  v_copy uuid;
begin
  if not public.has_capability('payment.reverse') then
    raise exception 'You are not allowed to reverse a payment.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Say why the payment is being reversed.' using errcode = '22023';
  end if;
  /* HELD WHILE IT IS CHECKED AND WRITTEN (Raptor H22, finance review). Read without a lock, two people pressing at the
     same moment both passed the check below and both wrote: two copies of one payment in the approval queue. */
  select * into v_pay from public.account_payments where id = p_payment for update;
  if not found then
    raise exception 'That payment no longer exists.' using errcode = 'P0002';
  end if;
  if v_pay.reversed_at is not null then
    raise exception 'That payment has already been reversed.' using errcode = '22023';
  end if;
  /*
   * NOR ONE SWORDFISH ALREADY PAID OVER. Reversing writes a fresh copy of an approved payment for
   * the engine to split, and the copy does not carry the flag -- so this would have turned frozen
   * history into a Raptor receipt, fees, trust and all. Imported history is frozen at what was
   * imported (CLAUDE.md); a correction to it is the firm's decision, made case by case.
   */
  if v_pay.paid_over_in_swordfish then
    raise exception 'That receipt was already paid over in Swordfish. It is history and cannot be reversed here.'
      using errcode = '22023';
  end if;

  /* NOR ONE WHOSE OVERPAYMENT WAS MOVED. Reversing re-splits a copy, which would make a second
     undecided overpayment of money already sitting on the other account -- free to be moved
     or refunded twice. */
  if exists (select 1 from public.payment_allocations a where a.payment_id = p_payment
               and a.status <> 'reversed' and a.excess_disposal = 'moved') then
    raise exception 'Its overpayment was moved to another of the debtor''s accounts. Reversing it here would count that money twice.'
      using errcode = '22023';
  end if;

  update public.account_payments
     set reversed_at = public.raptor_now(), reversal_reason = v_reason
   where id = p_payment;

  if v_pay.approved_at is not null then
    insert into public.account_payments (
      account_id, received_at, amount, method, reference, source, details, depositor_name,
      paid_to_client, is_demo, bank_line_id, created_by, replaces_payment_id,
      moved_from_allocation_id
    ) values (
      v_pay.account_id, v_pay.received_at, v_pay.amount, v_pay.method, v_pay.reference,
      v_pay.source, v_pay.details, v_pay.depositor_name,
      v_pay.paid_to_client, v_pay.is_demo,
      coalesce(v_pay.bank_line_id, (select l.id from public.bank_statement_lines l where l.payment_id = v_pay.id limit 1)),
      auth.uid(), v_pay.id,
      v_pay.moved_from_allocation_id
    )
    returning id into v_copy;
  end if;

  return v_copy;
end $function$;
