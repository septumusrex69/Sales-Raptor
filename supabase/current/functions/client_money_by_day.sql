-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_money_by_day(p_client uuid)
CREATE OR REPLACE FUNCTION public.client_money_by_day(p_client uuid)
 RETURNS TABLE(day date, capital numeric, collected numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with acct as (
    select a.id, a.handover_date, a.capital_handed_over
      from public.debtor_accounts a
      join public.companies c on c.id = a.company_id
     where coalesce(c.parent_company_id, c.id) = p_client
       and a.ended_as is distinct from 'withdrawn'
  ), handed as (
    select handover_date as day, sum(capital_handed_over) as capital, 0::numeric as collected
      from acct where handover_date is not null group by handover_date
  ), paid as (
    select (p.received_at at time zone 'Africa/Johannesburg')::date as day, 0::numeric as capital, sum(p.amount) as collected
      from public.account_payments p
     where p.account_id in (select id from acct)
       and p.reversed_at is null and p.rejected_at is null and not coalesce(p.is_demo, false)
     group by 1
  )
  select day, sum(capital), sum(collected) from (select * from handed union all select * from paid) x
   group by day order by day;
$function$;
