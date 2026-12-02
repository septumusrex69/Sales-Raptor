-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_first_notice_pending(p_run uuid)
CREATE OR REPLACE FUNCTION public.workflow_first_notice_pending(p_run uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
           select 1 from public.workflow_runs r
             join public.workflow_nodes n on n.version_id = r.version_id and n.statutory
            where r.id = p_run)
     and not exists (
           select 1 from public.workflow_run_steps s
            where s.run_id = p_run and s.state in ('sent', 'failed', 'skipped'))
$function$;
