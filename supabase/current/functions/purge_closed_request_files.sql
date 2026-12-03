-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- purge_closed_request_files()
CREATE OR REPLACE FUNCTION public.purge_closed_request_files()
 RETURNS integer
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  with gone as (
    update public.change_request_files f
       set data = null, purged_at = now()
      from public.change_requests r
     where r.id = f.request_id and f.data is not null
       and r.status in ('done', 'declined') and r.closed_at < now() - interval '30 days'
    returning f.id)
  select count(*)::int from gone
$function$;
