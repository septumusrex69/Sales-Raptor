-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- nav_request_count()
CREATE OR REPLACE FUNCTION public.nav_request_count()
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select (
    (select count(*) from public.change_requests
      where status = 'new' and parked_at is null and coalesce(public.current_user_role(), '') = 'Administrator')
    + (select count(*) from public.change_requests
      where created_by = auth.uid() and status = 'done' and tested_ok is null)
  )::integer
$function$;
