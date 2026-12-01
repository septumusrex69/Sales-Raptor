-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_creditors_on_run()
CREATE OR REPLACE FUNCTION public.trust_creditors_on_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_short numeric;
  v_paid_biz numeric;
  v_ptc_debt numeric;
  v_ptc_credited numeric;
  v_ptc_short numeric;
  v_ptc_resolved numeric;
  v_biz_ptc numeric;
  v_now numeric;
  v_so_owed numeric;
  v_so_credit numeric;
  v_so_credited numeric;
  v_so_short numeric;
  v_so_resolved numeric;
  v_biz_so numeric;
  v_so_now numeric;
begin
  -- WHEN THE RUN IS APPROVED ITS FIGURES FREEZE, AND THREE RECLASSIFICATIONS FALL DUE. No money
  -- moves here -- it is the same cash in the same account changing whose it is.
  if public.payover_run_is_open(old.status) and not public.payover_run_is_open(new.status)
     and new.status <> 'void' then
    /* A charge set off is what the client owes the firm, taken off this payover. The CLIENT side is
       written whole -- below nil, that minus is the "Client owes us" carried into the next run. The
       FIRM side is written below, only as far as trust money covered it (22 Oct). */
    if coalesce(new.charges_set_off, 0) <> 0 then
      insert into public.trust_creditor_entries (party, company_id, amount, reason, payover_run_id)
      values ('client', new.company_id, -new.charges_set_off,
              'Charges set off against payover ' || new.invoice_number, new.id);
    end if;
    /* A released overpayment stops being the debtor's and becomes the client's. */
    if coalesce(new.excess_released, 0) <> 0 then
      /* THE DEBTOR SIDE PER ACCOUNT, because a debtor's credit is held per account: written as one
         lump with no account it left each debtor's credit standing and a nameless minus beside
         it -- and the trust ledger page could not read it at all (8 Oct). */
      insert into public.trust_creditor_entries (party, company_id, account_id, amount, reason,
                                                payover_run_id, allocation_id, payment_id)
      select 'debtor', new.company_id, a.account_id, -l.excess_credit,
             'Overpayment released to the client on ' || new.invoice_number, new.id, a.id, a.payment_id
        from public.payover_run_lines l
        join public.payment_allocations a on a.id = l.allocation_id
       where l.run_id = new.id and a.excess_disposal = 'released' and l.excess_credit <> 0;
      insert into public.trust_creditor_entries (party, company_id, amount, reason, payover_run_id)
      values ('client', new.company_id, new.excess_released,
              'Overpayment released by the debtor, on ' || new.invoice_number, new.id);
    end if;

    /* WHAT THIS RUN STILL LEAVES THE CLIENT OWING, and what the client has paid into the BUSINESS
       account against its shortfalls -- shared by the two rules below. */
    v_short := greatest(-coalesce(new.net_payover, 0), 0);
    select coalesce(sum(e.amount), 0) into v_paid_biz
      from public.trust_creditor_entries e
     where e.company_id = new.company_id and e.party = 'client'
       and e.reason like 'Paid to the business account%';

    /* THE FIRM'S PTC SHARE, RECOVERED FROM THE CLIENT'S TRUST MONEY (the firm, 10 Oct). The shortfall
       is read as PTC debt first; business payments are read against it too, but never beyond what of
       it has been resolved (22 Oct -- the rest of them paid set-off). */
    select coalesce(-sum(e.amount), 0) into v_ptc_debt
      from public.trust_creditor_entries e
      join public.payment_allocations a on a.id = e.allocation_id
      join public.payover_runs r on r.id = a.payover_run_id
     where e.party = 'client' and e.company_id = new.company_id and a.paid_to_client
       and r.status in ('approved', 'sent', 'paid');
    select coalesce(sum(e.amount), 0) into v_ptc_credited
      from public.trust_creditor_entries e
     where e.company_id = new.company_id and e.party = 'firm' and e.reason like 'PTC share recovered%';
    v_ptc_short := least(v_short, greatest(v_ptc_debt, 0));
    v_ptc_resolved := greatest(v_ptc_debt - v_short, 0);
    v_biz_ptc := least(greatest(v_paid_biz, 0), v_ptc_resolved);
    v_now := round(v_ptc_resolved - v_biz_ptc - v_ptc_credited, 2);
    if v_now <> 0 then
      insert into public.trust_creditor_entries (party, company_id, amount, reason, payover_run_id)
      values ('firm', new.company_id, v_now,
              case when v_now > 0 then 'PTC share recovered from payover '
                   else 'PTC share recovered, taken back (a PTC was reversed), on ' end
                || new.invoice_number, new.id);
    end if;

    /* CHARGES SET OFF, CREDITED TO THE FIRM ONLY AS FAR AS TRUST MONEY COVERED THEM (the firm, 22 Oct).
       Per run, a set-off that nets to a debt is owed; one that nets to a credit is the firm's money
       moving to the client and is credited in full, as it always was. */
    select coalesce(sum(-e.amount) filter (where e.amount < 0), 0),
           coalesce(sum(-e.amount) filter (where e.amount > 0), 0)
      into v_so_owed, v_so_credit
      from public.trust_creditor_entries e
     where e.company_id = new.company_id and e.party = 'client'
       and e.reason like 'Charges set off against payover %';
    select coalesce(sum(e.amount), 0) into v_so_credited
      from public.trust_creditor_entries e
     where e.company_id = new.company_id and e.party = 'firm'
       and e.reason like 'Charges recovered from payover %';
    v_so_short := least(v_short - v_ptc_short, v_so_owed);
    v_so_resolved := v_so_owed - v_so_short;
    v_biz_so := least(greatest(v_paid_biz - v_biz_ptc, 0), v_so_resolved);
    v_so_now := round(v_so_resolved - v_biz_so + v_so_credit - v_so_credited, 2);
    if v_so_now <> 0 then
      insert into public.trust_creditor_entries (party, company_id, amount, reason, payover_run_id)
      values ('firm', new.company_id, v_so_now,
              'Charges recovered from payover ' || new.invoice_number
                || case when v_so_now = round(coalesce(new.charges_set_off, 0), 2) then ''
                        when v_so_now > 0 then ' (as far as the client''s trust money has covered the charges)'
                        else ' (less than was credited: not covered by the client''s trust money)' end,
              new.id);
    end if;
  end if;

  -- AND WHEN IT IS PAID, THE MONEY ACTUALLY LEAVES. This is the only one of the three that moves
  -- cash, which is why it hangs off paid_at and not off the status alone.
  if old.paid_at is null and new.paid_at is not null and coalesce(new.net_payover, 0) <> 0 then
    insert into public.trust_creditor_entries (party, company_id, amount, reason, payover_run_id)
    values ('client', new.company_id, -new.net_payover,
            'Payover ' || new.invoice_number || ' paid to the client', new.id);
  end if;
  return new;
end $function$;
