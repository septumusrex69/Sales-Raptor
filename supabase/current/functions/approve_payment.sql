-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- approve_payment(p_payment uuid)
CREATE OR REPLACE FUNCTION public.approve_payment(p_payment uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pay public.account_payments%rowtype;
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to approve payments.' using errcode = '42501';
  end if;

  select * into v_pay from public.account_payments where id = p_payment;
  if not found then raise exception 'That payment no longer exists.'; end if;
  if v_pay.reversed_at is not null then
    raise exception 'That payment was reversed. It cannot be approved.';
  end if;
  if v_pay.rejected_at is not null then
    raise exception 'That receipt was rejected. Put it back first if it should be approved.'
      using errcode = '22023';
  end if;
  /* MONEY SWORDFISH HAS ALREADY PAID OVER IS NOT APPROVABLE, EVER.
     Approving it would split it, raise a trust creditor for the client, and put it in a Raptor
     payover run -- paying the client a second time for money they were remitted years ago. It is
     refused here as well as being kept out of the queue, because the queue is a list and this is
     the rule. */
  if v_pay.paid_over_in_swordfish then
    raise exception 'That receipt was already paid over in Swordfish. It is history and cannot be approved again.'
      using errcode = '22023';
  end if;
  /* ALREADY APPROVED IS A NO-OP, NOT A FAILURE: two people pressing Approve all at the same
     moment is the ordinary case on a morning's list, and the second must not see an error. */
  if v_pay.approved_at is not null then return p_payment; end if;

  /* THE ALLOCATION DATE IS SET HERE, AND ONLY HERE.
     THE FIRM: "if a payment was made a PTC, let's say on the 5th of September and only processed
     today, it will only be processed with this import date... or if a payment was in suspense, it
     was made on the 5th of September, it missed the first payment run in which it was supposed to
     be. So it should be running in the payment run."
     Both are the same rule: the day the money is PROCESSED decides which payover it goes out on,
     and the day the debtor paid is a different fact that stays on received_at. Approval is the
     single moment a payment is processed, so one place sets it and a released-from-suspense
     receipt needs no special case -- it comes back to this queue and is approved like any other.
     THE FIRM'S DAY, not the server's: the database is UTC and Johannesburg is ahead of it, so
     around midnight the two disagree about which cycle a receipt falls in. */
  update public.account_payments
     set approved_at = public.raptor_now(), approved_by = auth.uid(),
         allocated_on = public.raptor_today()
   where id = p_payment;

  /* AND THE SPLIT HAPPENS NOW, which is the whole point of the gate. */
  perform public.allocate_payment(p_payment);
  return p_payment;
end $function$;
