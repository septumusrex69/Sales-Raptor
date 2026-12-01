-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- company_intake_by_day(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.company_intake_by_day(p_from date, p_to date)
 RETURNS TABLE(day date, accounts integer, capital numeric, new_accounts integer, new_capital numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with acct as (
    select a.handover_date, a.capital_handed_over,
           coalesce(c.parent_company_id, c.id) as client
      from public.debtor_accounts a
      join public.companies c on c.id = a.company_id
     where a.handover_date is not null
  ),
  first_in as (
    select client, min(handover_date) as first_day from acct group by client
  )
  select a.handover_date,
         count(*)::integer,
         coalesce(sum(a.capital_handed_over), 0),
         (count(*) filter (where a.handover_date < (f.first_day + interval '3 months')::date))::integer,
         coalesce(sum(a.capital_handed_over) filter (where a.handover_date < (f.first_day + interval '3 months')::date), 0)
    from acct a
    join first_in f on f.client = a.client
   where a.handover_date between p_from and p_to
   group by a.handover_date
   order by a.handover_date;
$function$;
