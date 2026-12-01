-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_bank_costs(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.trust_bank_costs(p_from date, p_to date)
 RETURNS TABLE(interest numeric, charges numeric, repaid numeric, interest_to_date numeric, charges_to_date numeric, repaid_to_date numeric, firm_held numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with e as (
    select amount, public.firm_entry_kind(reason) as kind,
           (entry_at at time zone 'Africa/Johannesburg')::date between p_from and p_to as in_period
      from public.trust_creditor_entries
     where party = 'firm'
  )
  select coalesce(sum(amount) filter (where kind = 'bank_interest' and in_period), 0),
         coalesce(-sum(amount) filter (where kind = 'bank_charge' and in_period), 0),
         coalesce(sum(amount) filter (where kind = 'transfer_in' and in_period), 0),
         coalesce(sum(amount) filter (where kind = 'bank_interest'), 0),
         coalesce(-sum(amount) filter (where kind = 'bank_charge'), 0),
         coalesce(sum(amount) filter (where kind = 'transfer_in'), 0),
         coalesce(sum(amount), 0)
    from e
  having public.has_capability('business.view')
$function$;
