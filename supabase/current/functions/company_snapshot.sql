-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- company_snapshot(p_from date, p_to date, p_quiet_days integer)
CREATE OR REPLACE FUNCTION public.company_snapshot(p_from date, p_to date, p_quiet_days integer DEFAULT 30)
 RETURNS TABLE(intake_accounts integer, intake_clients integer, intake_capital numeric, book_accounts integer, book_capital numeric, book_clients integer, active_accounts integer, active_capital numeric, active_clients integer, unallocated_active integer, quiet_accounts integer, never_actioned integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    count(*) filter (where handover_date between p_from and p_to)::integer,
    count(distinct company_id) filter (where handover_date between p_from and p_to)::integer,
    coalesce(sum(capital_handed_over) filter (where handover_date between p_from and p_to), 0),
    count(*)::integer,
    coalesce(sum(capital_handed_over), 0),
    count(distinct company_id)::integer,
    count(*) filter (where status ilike 'Active%')::integer,
    coalesce(sum(capital_outstanding) filter (where status ilike 'Active%'), 0),
    count(distinct company_id) filter (where status ilike 'Active%')::integer,
    count(*) filter (where status ilike 'Active%' and assigned_to is null)::integer,
    count(*) filter (
      where status ilike 'Active%'
        and last_action_at is not null
        and last_action_at < (public.raptor_today() - p_quiet_days)
    )::integer,
    count(*) filter (where status ilike 'Active%' and last_action_at is null)::integer
  from public.debtor_accounts;
$function$;
