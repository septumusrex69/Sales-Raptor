-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_bank_statement_line()
CREATE OR REPLACE FUNCTION public.protect_bank_statement_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  new.bank_account := old.bank_account;
  new.line_key := old.line_key;
  new.txn_date := old.txn_date;
  new.amount := old.amount;
  new.balance := old.balance;
  new.description := old.description;
  new.direction := old.direction;
  new.imported_at := old.imported_at;
  new.imported_by := old.imported_by;
  -- A PAYMENT ONCE MADE IS NOT UNMADE FROM HERE. Reversing a receipt is what FinancePayments
  -- does, through the ledger, with a reason written on it.
  --
  -- EXCEPT WHERE THE PAYMENT WAS REJECTED, which is the one case where nothing was ever made.
  -- The firm: "there are no way to reject payments that are imported... I do not want to approve
  -- them." A rejected receipt never reached allocate_payment, never moved a balance and never
  -- reached a payover run -- so there is no ledger to reverse it through, and leaving the line
  -- pointing at it would keep the money claimed by a payment nobody is going to make. The line
  -- has to go back on the unallocated list to be placed properly, and it cannot while it is held.
  --
  -- NARROW ON PURPOSE, AND IT ASKS THE PAYMENT RATHER THAN TRUSTING THE CALLER: only a clearing
  -- (new.payment_id is null), and only where that payment really carries a rejection. Anything
  -- else -- a different payment, a half-written one, an approved one -- is refused exactly as
  -- before.
  --
  -- AND WHERE IT WAS REVERSED AND NOTHING LIVE HOLDS THE LINE (10 Oct): reverse_payment_to_unplaced
  -- reverses the approved receipt (its ledger answered by counter-entries) and rejects the copy,
  -- and the line still names the ORIGINAL. Cleared only when no payment on the line is neither
  -- reversed nor rejected -- otherwise the money is still claimed.
  if old.payment_id is not null
     and not (new.payment_id is null
              and (exists (select 1 from public.account_payments p
                            where p.id = old.payment_id and p.rejected_at is not null)
                   or (exists (select 1 from public.account_payments p
                                where p.id = old.payment_id and p.reversed_at is not null)
                       and not exists (select 1 from public.account_payments s
                                        where s.bank_line_id = old.id
                                          and s.reversed_at is null and s.rejected_at is null))))
  then
    new.payment_id := old.payment_id;
    new.account_id := old.account_id;
  end if;
  -- PROMPT 12: WHAT A LINE WAS SAID TO BE, ONCE SAID, STAYS SAID. It wrote a ledger entry, and the
  -- ledger is append-only; a wrong allocation is answered with a counter-entry, not a rewrite.
  if old.allocation_kind is not null then
    new.allocation_kind := old.allocation_kind;
    new.allocation_reason := old.allocation_reason;
    new.trust_entry_id := old.trust_entry_id;
    new.allocated_at := old.allocated_at;
    new.allocated_by := old.allocated_by;
  end if;
  -- S10: WHICH SWORDFISH DEBIT A LINE WAS is written by allocate_swordfish_line alone, and then stays said.
  if new.swordfish_kind is distinct from old.swordfish_kind
     and coalesce(current_setting('raptor.swordfish_line', true), '') <> 'on' then
    new.swordfish_kind := old.swordfish_kind;
  end if;
  return new;
end
$function$;
