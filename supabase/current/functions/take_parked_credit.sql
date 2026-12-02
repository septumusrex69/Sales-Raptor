-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- take_parked_credit(p_allocation uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.take_parked_credit(p_allocation uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.payment_allocations%rowtype;
  v_id uuid;
  v_why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.has_capability('finance.view') then
    raise exception 'Taking a parked credit is not yours to do.' using errcode = '42501';
  end if;
  if v_why is null then
    raise exception 'Say why it is being taken.' using errcode = '22023';
  end if;

  /* HELD WHILE IT IS CHECKED AND WRITTEN (Raptor H22, finance review). Read without a lock, two people pressing at the
     same moment both passed the check below and both wrote: the same parked credit taken to the firm twice. */
  select * into v_a from public.payment_allocations where id = p_allocation for update;
  if not found then raise exception 'That allocation no longer exists.' using errcode = 'P0002'; end if;
  if v_a.excess_disposal is distinct from 'parked' then
    raise exception 'That overpayment is not parked.' using errcode = '22023';
  end if;
  if v_a.excess_taken_at is not null then
    raise exception 'That credit has already been taken.' using errcode = '22023';
  end if;
  /*
   * IT WAITS OUT ITS PERIOD. The firm's instruction was "taken to the firm after a period" -- the
   * period is the point. Taking it the day it is parked is keeping a debtor's money, not giving up
   * on returning it, and the difference is the only thing that makes this defensible.
   */
  if v_a.excess_parked_until > public.raptor_today() then
    raise exception 'That credit is parked until %. It cannot be taken before then.',
      to_char(v_a.excess_parked_until, 'DD Mon YYYY') using errcode = '22023';
  end if;

  /*
   * TWO ENTRIES, NOT AN EDIT. The ledger is append-only and has no update or delete policy at all
   * -- check-financial-immutability exists to keep it that way. So the debtor's balance is reduced
   * by a new negative entry and the firm's raised by a matching positive one, and the pair carries
   * the allocation it came from. Nothing that was written is rewritten.
   */
  insert into public.trust_creditor_entries (party, account_id, allocation_id, amount, reason, created_by)
  values ('debtor', v_a.account_id, p_allocation, -round(v_a.excess_credit, 2),
          'Parked credit taken to the firm - ' || v_why, auth.uid());

  insert into public.trust_creditor_entries (party, account_id, allocation_id, amount, reason, created_by)
  values ('firm', v_a.account_id, p_allocation, round(v_a.excess_credit, 2),
          'Parked credit taken to the firm - ' || v_why, auth.uid())
  returning id into v_id;

  update public.payment_allocations
     set excess_taken_at = public.raptor_now(), excess_taken_by = auth.uid(), excess_taken_reason = v_why
   where id = p_allocation;

  return v_id;
end $function$;
