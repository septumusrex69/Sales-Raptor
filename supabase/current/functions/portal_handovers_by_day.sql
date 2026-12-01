-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- portal_handovers_by_day(p_client uuid, p_from date)
CREATE OR REPLACE FUNCTION public.portal_handovers_by_day(p_client uuid, p_from date)
 RETURNS TABLE(day date, accounts integer, capital numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select a.handover_date as day, count(*)::integer as accounts, coalesce(sum(a.capital_handed_over), 0) as capital
    from public.debtor_accounts a
    join public.companies c on c.id = a.company_id
   where coalesce(c.parent_company_id, c.id) = p_client
     and a.handover_date >= p_from
   group by a.handover_date
   order by a.handover_date;
$function$;
