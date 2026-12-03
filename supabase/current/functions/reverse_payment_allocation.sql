-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reverse_payment_allocation()
CREATE OR REPLACE FUNCTION public.reverse_payment_allocation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.reversed_at is null or old.reversed_at is not null then return new; end if;
  /* S20: A PAYMENT CARRYING A POSTED CORRECTION (a payment found late was placed before it), or a correction
     receipt itself, is not reversed here: the correction would be left behind on the next run. */
  /* S20 review: only a correction receipt, and the payment found late that a posted correction placed, are refused
     -- finance reverses those by hand. A LATER receipt on a corrected account reverses (below, without a replay). */
  if new.source = 'correction'
     or exists (select 1 from public.payment_restatements r where r.payment_id = new.id and r.status = 'posted') then
    raise exception 'This payment was placed by a correction for a payment found late. Finance reverses it by hand.'
      using errcode = '22023';
  end if;

  update public.account_fees
     set cancelled_at = public.raptor_now(),
         cancel_reason = coalesce(new.reversal_reason, 'The payment was reversed')
   where payment_id = new.id and annexure_item = '9' and source = 'raptor' and cancelled_at is null;

  /* The invoiced part, which the replay below will not touch. */
  update public.debtor_accounts d
     set capital_outstanding = coalesce(d.capital_outstanding, 0) + x.cap
    from (select a.account_id, sum(a.to_capital) as cap
            from public.payment_allocations a
           where a.payment_id = new.id
             and a.status <> 'reversed'
             and public.allocation_is_invoiced(a.payover_run_id)
           group by a.account_id) x
   where d.id = x.account_id;

  /* THE TRUST LEDGER TAKES BACK AN INVOICED SPLIT TOO (10 Oct). Every entry the allocation wrote
     -- the client's share, the firm's fees, a debtor's credit, a released overpayment -- answered
     by its opposite, exactly as reallocate_account does for the un-invoiced ones it removes. The
     client then owes back what it was paid from this receipt (set off by the reversal line on
     its next run), and the firm gives back fees it earned on money that was not this debtor's.
     Without this the ledger kept the client square while the next run took the money back, and a
     copy approved again on the same account credited -- and paid -- the client a second time. */
  insert into public.trust_creditor_entries (party, company_id, account_id, amount, reason, payment_id, allocation_id)
  select e.party, e.company_id, e.account_id, -e.amount, 'Payment reversed: ' || e.reason,
         e.payment_id, e.allocation_id
    from public.trust_creditor_entries e
    join public.payment_allocations a on a.id = e.allocation_id
   where a.payment_id = new.id
     and a.status <> 'reversed'
     and public.allocation_is_invoiced(a.payover_run_id);

  /* MARKED, NOT DELETED, WHERE IT IS ALREADY IN AN APPROVED RUN: the invoice stands and the
     correction is a negative line in the next one. reallocate_account leaves those rows be. */
  /* S20 review: AN ACCOUNT CARRYING A CORRECTION IS NOT REPLAYED (a replay would split the payments again and keep
     the corrections). Its reversal is the invoiced path above, applied to the rest as well: capital back and every
     trust entry answered by its opposite, for this payment's un-invoiced split and for every correction of it;
     then all of them marked reversed. Nothing posted is edited; an issued run gets its reversal line next run. */
  if exists (select 1 from public.account_payments c where c.account_id = new.account_id and c.source = 'correction') then
    update public.debtor_accounts d
       set capital_outstanding = coalesce(d.capital_outstanding, 0) + x.cap
      from (select a.account_id, sum(a.to_capital) as cap
              from public.payment_allocations a
             where a.status <> 'reversed'
               and ((a.payment_id = new.id and not public.allocation_is_invoiced(a.payover_run_id))
                    or a.payment_id in (select c.id from public.account_payments c where c.corrects_payment_id = new.id))
             group by a.account_id) x
     where d.id = x.account_id;
    insert into public.trust_creditor_entries (party, company_id, account_id, amount, reason, payment_id, allocation_id)
    select e.party, e.company_id, e.account_id, -e.amount, 'Payment reversed: ' || e.reason, e.payment_id, e.allocation_id
      from public.trust_creditor_entries e
      join public.payment_allocations a on a.id = e.allocation_id
     where a.status <> 'reversed'
       and ((a.payment_id = new.id and not public.allocation_is_invoiced(a.payover_run_id))
            or a.payment_id in (select c.id from public.account_payments c where c.corrects_payment_id = new.id));
    update public.payment_allocations
       set status = 'reversed'
     where payment_id = new.id
        or payment_id in (select c.id from public.account_payments c where c.corrects_payment_id = new.id);
    return new;
  end if;

  update public.payment_allocations
     set status = 'reversed'
   where payment_id = new.id;

  perform public.reallocate_account(new.account_id);
  return new;
end $function$;
