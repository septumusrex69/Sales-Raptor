-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- firm_entry_kind(p_reason text)
CREATE OR REPLACE FUNCTION public.firm_entry_kind(p_reason text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case
    when p_reason like 'Drawn to the business account - %' then 'drawing'
    when p_reason like 'Charges recovered from payover %' then 'charge_recovered'
    when p_reason like 'Fees, interest and commission earned%' then 'earned'
    when p_reason like 'Parked credit taken to the firm%'
      or p_reason like 'Parked credit returned to the debtor%' then 'credit'
    when p_reason like 'Bank charges - %' then 'bank_charge'
    when p_reason like 'Paid in from the business account - %' then 'transfer_in'
    when p_reason like 'Bank interest received - %' then 'bank_interest'
    else 'other'
  end
$function$;
