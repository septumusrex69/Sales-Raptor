-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_account_outcomes(p_client uuid)
CREATE OR REPLACE FUNCTION public.client_account_outcomes(p_client uuid)
 RETURNS TABLE(outcome text, accounts integer, capital numeric, collected numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- WHAT BECAME OF A CLIENT'S ACCOUNTS (the firm, 18 Oct: "recovered, active, and closed ... I don't
  -- think withdrawn accounts should be shown and taken into account"). Recovered is paid up or
  -- settled; active is the live book, on hold included; closed is everything else that ended. A
  -- withdrawn account is the client taking it back, not an outcome of our work, so it is left out of
  -- the counts AND the recovery rate. Collected is what came in on each, reversals and rejections
  -- out, as client_book_summary counts it.
  with acct as (
    select a.id, a.capital_handed_over,
           case when a.ended_as in ('paid_up', 'settled') then 'recovered'
                when a.book in ('active', 'on_hold') then 'active'
                else 'closed' end as outcome
      from public.debtor_accounts a
      join public.companies c on c.id = a.company_id
     where coalesce(c.parent_company_id, c.id) = p_client
       and a.ended_as is distinct from 'withdrawn'
  ),
  paid as (
    select p.account_id, sum(p.amount) as amount
      from public.account_payments p
     where p.account_id in (select id from acct)
       and p.reversed_at is null and p.rejected_at is null and not coalesce(p.is_demo, false)
     group by p.account_id
  )
  select a.outcome, count(*)::integer, coalesce(sum(a.capital_handed_over), 0), coalesce(sum(p.amount), 0)
    from acct a left join paid p on p.account_id = a.id
   group by a.outcome;
$function$;
