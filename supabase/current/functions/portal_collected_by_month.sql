-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- portal_collected_by_month(p_client uuid, p_from date)
CREATE OR REPLACE FUNCTION public.portal_collected_by_month(p_client uuid, p_from date)
 RETURNS TABLE(month date, collected numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select date_trunc('month', (p.received_at at time zone 'Africa/Johannesburg'))::date as month,
         sum(p.amount) as collected
    from public.account_payments p
    join public.debtor_accounts a on a.id = p.account_id
    join public.companies c on c.id = a.company_id
   where coalesce(c.parent_company_id, c.id) = p_client
     and p.reversed_at is null and p.rejected_at is null and not coalesce(p.is_demo, false)
     and (p.received_at at time zone 'Africa/Johannesburg')::date >= p_from
   group by 1
   order by 1;
$function$;
