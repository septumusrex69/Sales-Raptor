-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_intake_by_day(p_client uuid, p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.client_intake_by_day(p_client uuid, p_from date, p_to date)
 RETURNS TABLE(day date, accounts integer, capital numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- ONE CLIENT'S HANDOVERS BY DAY (the firm, 18 Oct, on the client page: "graphs showing their
  -- handovers ... every month ... the amount ... the number"). The client and its sub-accounts, as
  -- everywhere a client's book is counted; the months are cut in the browser (intakeMonthBars).
  select a.handover_date, count(*)::integer, coalesce(sum(a.capital_handed_over), 0)
    from public.debtor_accounts a
    join public.companies c on c.id = a.company_id
   where coalesce(c.parent_company_id, c.id) = p_client
     and a.handover_date between p_from and p_to
   group by a.handover_date
   order by a.handover_date;
$function$;
