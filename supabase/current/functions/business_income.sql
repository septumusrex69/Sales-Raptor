-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- business_income(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.business_income(p_from date, p_to date)
 RETURNS TABLE(company_id uuid, company_name text, interest numeric, costs numeric, commission numeric, commission_vat numeric, credit_taken numeric, charges_raised numeric, bank_interest numeric, other numeric, total numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with firm as (
    select coalesce(e.company_id, d.company_id) as company_id,
           public.firm_entry_kind(e.reason) as kind, e.amount, a.id as alloc_id,
           a.to_interest, a.to_costs, a.commission, a.commission_vat
      from public.trust_creditor_entries e
      left join public.payment_allocations a on a.id = e.allocation_id
      left join public.debtor_accounts d on d.id = e.account_id
     where e.party = 'firm'
       and (e.entry_at at time zone 'Africa/Johannesburg')::date between p_from and p_to
  ),
  lines as (
    select company_id,
           -- A RECEIPT'S EARNINGS ARE SPLIT ONLY WHERE THE ALLOCATION IS THERE TO SPLIT THEM BY;
           -- an earned entry with none falls to `other`, whole, rather than being guessed apart.
           sum(case when kind = 'earned' and alloc_id is not null then coalesce(to_interest, 0) else 0 end) as interest,
           sum(case when kind = 'earned' and alloc_id is not null then coalesce(to_costs, 0) else 0 end) as costs,
           sum(case when kind = 'earned' and alloc_id is not null then coalesce(commission, 0) else 0 end) as commission,
           sum(case when kind = 'earned' and alloc_id is not null then coalesce(commission_vat, 0) else 0 end) as commission_vat,
           sum(case when kind = 'credit' then amount else 0 end) as credit_taken,
           0::numeric as charges_raised,
           -- THE BANK'S INTEREST ON THE TRUST ACCOUNT IS THE FIRM'S INTEREST INCOME (the firm, 8 Oct:
           -- "The regulator said that we can take it"). Its own line, not "other".
           sum(case when kind = 'bank_interest' then amount else 0 end) as bank_interest,
           sum(case when kind not in ('earned', 'credit', 'bank_interest') or (kind = 'earned' and alloc_id is null) then amount else 0 end)
             -- AND WHATEVER THE SPLIT DID NOT ACCOUNT FOR, so the parts always sum to the ledger.
             + sum(case when kind = 'earned' and alloc_id is not null
                        then amount - (coalesce(to_interest, 0) + coalesce(to_costs, 0)
                                       + coalesce(commission, 0) + coalesce(commission_vat, 0))
                        else 0 end) as other
      from firm
     where kind not in ('drawing', 'charge_recovered', 'bank_charge', 'transfer_in')
     group by company_id
    union all
    select c.company_id, 0, 0, 0, 0, 0, sum(c.amount + c.vat), 0, 0
      from public.client_charges c
     where c.cancelled_at is null and c.raised_on between p_from and p_to
       /* S10: a balance brought forward from Swordfish was billed there; it is not income again. */
       and c.kind <> 'brought_forward'
     group by c.company_id
  )
  select l.company_id, co.name,
         sum(l.interest), sum(l.costs), sum(l.commission), sum(l.commission_vat),
         sum(l.credit_taken), sum(l.charges_raised), sum(l.bank_interest), sum(l.other),
         sum(l.interest + l.costs + l.commission + l.commission_vat + l.credit_taken
             + l.charges_raised + l.bank_interest + l.other)
    from lines l
    left join public.companies co on co.id = l.company_id
   where public.has_capability('business.income')
   group by l.company_id, co.name
   order by 11 desc
$function$;
