-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- overpayments_kept()
CREATE OR REPLACE FUNCTION public.overpayments_kept()
 RETURNS TABLE(amount numeric, accounts integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(sum(a.excess_credit), 0), count(distinct a.account_id)::integer
    from public.payment_allocations a
   where a.excess_disposal = 'parked'
     and a.status <> 'reversed'
     and a.excess_taken_at is null
  having public.has_capability('finance.view')
$function$;
