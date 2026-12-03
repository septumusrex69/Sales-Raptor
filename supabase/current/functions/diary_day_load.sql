-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- diary_day_load(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.diary_day_load(p_from date, p_to date)
 RETURNS TABLE(owner_id uuid, due_on date, entries integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select owner_id, due_on, count(*)::integer
  from public.diary_entries
  where state = 'open' and due_on between p_from and p_to
  group by owner_id, due_on;
$function$;
