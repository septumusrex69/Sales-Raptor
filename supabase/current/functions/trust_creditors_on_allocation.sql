-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_creditors_on_allocation()
CREATE OR REPLACE FUNCTION public.trust_creditors_on_allocation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company uuid;
  v_demo boolean;
  v_firm numeric;
  v_client numeric;
begin
  if new.status = 'reversed' then return new; end if;

  select p.is_demo, d.company_id into v_demo, v_company
    from public.account_payments p
    join public.debtor_accounts d on d.id = p.account_id
   where p.id = new.payment_id;
  if coalesce(v_demo, false) then return new; end if;

  -- A PTC MAKES THE CLIENT A TRUST DEBTOR, NOT A CREDITOR.
  -- The firm: "the trust can have creditors or debtors, because PTCs of debtors paid to clients
  -- owe the trust." No money came in -- the debtor paid the client's own bank -- but the firm's
  -- fees, interest and commission were earned all the same, and the client now owes them. This
  -- used to return early, so a PTC was invisible to the trust position while the payover quietly
  -- set it off: the two disagreed about the same money.
  if new.paid_to_client then
    v_firm := coalesce(new.to_interest, 0) + coalesce(new.to_costs, 0)
            + coalesce(new.commission, 0) + coalesce(new.commission_vat, 0);
    if v_firm <> 0 then
      insert into public.trust_creditor_entries (
        party, company_id, account_id, amount, reason, payment_id, allocation_id)
      values ('client', v_company, new.account_id, -v_firm,
        'Paid straight to the client, so they owe the trust the fees and commission',
        new.payment_id, new.id);
    end if;
    return new;
  end if;

  /* THE RECEIPT SPLITS THREE WAYS AND THE THREE ADD BACK TO IT EXACTLY -- checked across every
     allocation on the book before this was written, to the cent. */
  v_firm := coalesce(new.to_interest, 0) + coalesce(new.to_costs, 0)
          + coalesce(new.commission, 0) + coalesce(new.commission_vat, 0);
  v_client := coalesce(new.to_capital, 0) - coalesce(new.commission, 0)
            - coalesce(new.commission_vat, 0);

  if v_firm <> 0 then
    insert into public.trust_creditor_entries (
      party, company_id, account_id, amount, reason, payment_id, allocation_id)
    values ('firm', v_company, new.account_id, v_firm,
      'Fees, interest and commission earned, held in trust until drawn', new.payment_id, new.id);
  end if;
  if v_client <> 0 then
    insert into public.trust_creditor_entries (
      party, company_id, account_id, amount, reason, payment_id, allocation_id)
    values ('client', v_company, new.account_id, v_client,
      'Capital recovered, less commission, held for the client', new.payment_id, new.id);
  end if;
  if coalesce(new.excess_credit, 0) <> 0 then
    insert into public.trust_creditor_entries (
      party, company_id, account_id, amount, reason, payment_id, allocation_id)
    values ('debtor', v_company, new.account_id, new.excess_credit,
      'Paid more than the account owed, held for the debtor', new.payment_id, new.id);
  end if;
  return new;
end $function$;
