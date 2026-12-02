-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- return_parked_credit(p_allocation uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.return_parked_credit(p_allocation uuid, p_reason text)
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
    raise exception 'Returning a parked credit is not yours to do.' using errcode = '42501';
  end if;
  if v_why is null then
    raise exception 'Say why it is being given back.' using errcode = '22023';
  end if;

  /* HELD WHILE IT IS CHECKED AND WRITTEN (Raptor H22, finance review). Read without a lock, two people pressing at the
     same moment both passed the check below and both wrote: the same credit given back twice. */
  select * into v_a from public.payment_allocations where id = p_allocation for update;
  if not found then raise exception 'That allocation no longer exists.' using errcode = 'P0002'; end if;
  if v_a.excess_taken_at is null then
    raise exception 'That credit was never taken, so there is nothing to give back.' using errcode = '22023';
  end if;

  /*
   * THE DEBTOR CAME BACK. The firm takes a parked credit because nobody claimed it, and somebody
   * claiming it afterwards is exactly the case this has to survive -- so it reverses, and reverses
   * the same way it moved: two fresh entries, nothing rewritten.
   */
  insert into public.trust_creditor_entries (party, account_id, allocation_id, amount, reason, created_by)
  values ('firm', v_a.account_id, p_allocation, -round(v_a.excess_credit, 2),
          'Parked credit returned to the debtor - ' || v_why, auth.uid());

  insert into public.trust_creditor_entries (party, account_id, allocation_id, amount, reason, created_by)
  values ('debtor', v_a.account_id, p_allocation, round(v_a.excess_credit, 2),
          'Parked credit returned to the debtor - ' || v_why, auth.uid())
  returning id into v_id;

  update public.payment_allocations
     set excess_taken_at = null, excess_taken_by = null,
         excess_taken_reason = 'Given back: ' || v_why
   where id = p_allocation;

  return v_id;
end $function$;
