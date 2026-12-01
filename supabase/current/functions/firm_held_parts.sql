-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- firm_held_parts()
CREATE OR REPLACE FUNCTION public.firm_held_parts()
 RETURNS TABLE(commission numeric, commission_vat numeric, costs numeric, interest numeric, charges_recovered numeric, credit_taken numeric, bank_interest numeric, other numeric, bank_charges numeric, paid_in numeric, drawn numeric, held numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with firm as (
    select public.firm_entry_kind(e.reason) as kind, e.amount, a.id as alloc_id,
           coalesce(a.to_interest, 0) as i, coalesce(a.to_costs, 0) as c,
           coalesce(a.commission, 0) as cm, coalesce(a.commission_vat, 0) as v
      from public.trust_creditor_entries e
      left join public.payment_allocations a on a.id = e.allocation_id
     where e.party = 'firm'
  )
  select
    coalesce(sum(cm) filter (where kind = 'earned' and alloc_id is not null), 0),
    coalesce(sum(v)  filter (where kind = 'earned' and alloc_id is not null), 0),
    coalesce(sum(c)  filter (where kind = 'earned' and alloc_id is not null), 0),
    coalesce(sum(i)  filter (where kind = 'earned' and alloc_id is not null), 0),
    coalesce(sum(amount) filter (where kind = 'charge_recovered'), 0),
    coalesce(sum(amount) filter (where kind = 'credit'), 0),
    coalesce(sum(amount) filter (where kind = 'bank_interest'), 0),
    -- WHATEVER IS NOT ONE OF THE NAMED PARTS, INCLUDING ANY RECEIPT'S REMAINDER AFTER ITS FOUR, so
    -- the parts always sum to the ledger.
    coalesce(sum(amount) filter (where kind = 'other' or (kind = 'earned' and alloc_id is null)), 0)
      + coalesce(sum(amount - (i + c + cm + v)) filter (where kind = 'earned' and alloc_id is not null), 0),
    coalesce(sum(amount) filter (where kind = 'bank_charge'), 0),
    coalesce(sum(amount) filter (where kind = 'transfer_in'), 0),
    coalesce(sum(amount) filter (where kind = 'drawing'), 0),
    coalesce(sum(amount), 0)
    from firm
  -- HAVING, not WHERE: an aggregate over no rows is still a row, and without the tick it must be none.
  having public.has_capability('finance.view')
$function$;
