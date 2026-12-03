-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- firm_trust_split(p_company uuid)
CREATE OR REPLACE FUNCTION public.firm_trust_split(p_company uuid DEFAULT NULL::uuid)
 RETURNS TABLE(held numeric, drawable numeric, waiting numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with e as (
    select x.amount,
           case when public.firm_entry_kind(x.reason) in ('credit', 'bank_interest', 'transfer_in') then false
                when x.allocation_id is not null then not public.firm_run_settled(a.payover_run_id)
                when x.payover_run_id is not null then not public.firm_run_settled(x.payover_run_id)
                else false end as waits
      from public.trust_creditor_entries x
      left join public.payment_allocations a on a.id = x.allocation_id
     where x.party = 'firm' and (p_company is null or x.company_id = p_company)
  ), t as (
    select coalesce(sum(amount), 0) as held,
           coalesce(sum(amount) filter (where not waits), 0) as free,
           coalesce(sum(amount) filter (where waits), 0) as pend
      from e
  )
  select round(held, 2),
         round(greatest(free + least(pend, 0), 0), 2),
         round(least(greatest(pend, 0), greatest(held, 0)), 2)
    from t
   where public.has_capability('finance.view') or public.has_capability('business.view')
$function$;
