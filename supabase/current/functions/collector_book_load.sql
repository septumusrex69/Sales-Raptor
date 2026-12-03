-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- collector_book_load()
CREATE OR REPLACE FUNCTION public.collector_book_load()
 RETURNS TABLE(user_id uuid, in_play_accounts integer, in_play_value numeric, total_accounts integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    assigned_to,
    count(*) filter (where status ilike 'Active%')::integer,
    coalesce(sum(capital_outstanding) filter (where status ilike 'Active%'), 0),
    count(*)::integer
  from public.debtor_accounts
  where assigned_to is not null
  group by assigned_to;
$function$;
