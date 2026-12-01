-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_version_is_draft(p_version uuid)
CREATE OR REPLACE FUNCTION public.workflow_version_is_draft(p_version uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select state = 'draft' from public.workflow_versions where id = p_version;
$function$;
