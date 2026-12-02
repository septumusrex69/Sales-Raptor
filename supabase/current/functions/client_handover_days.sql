-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_handover_days(p_from date)
CREATE OR REPLACE FUNCTION public.client_handover_days(p_from date)
 RETURNS TABLE(company_id uuid, name text, account_owner_id uuid, day date, accounts integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- EACH CLIENT'S HANDOVER DAYS SINCE p_from (S8, 18 Oct: "patterns in terms of dates we receive
  -- handovers ... especially from existing clients"). The top-level client, its sub-accounts rolled
  -- in; one row a day it handed over. The rhythm is read in the browser (clientRhythm.ts).
  select coalesce(c.parent_company_id, c.id), max(p.name), max(p.account_owner_id::text)::uuid, a.handover_date, count(*)::integer
    from public.debtor_accounts a
    join public.companies c on c.id = a.company_id
    join public.companies p on p.id = coalesce(c.parent_company_id, c.id)
   where a.handover_date >= p_from
   group by coalesce(c.parent_company_id, c.id), a.handover_date
   order by 1, 4;
$function$;
