-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_publish(p_version uuid)
CREATE OR REPLACE FUNCTION public.workflow_publish(p_version uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_workflow uuid;
begin
  select workflow_id into v_workflow from public.workflow_versions where id = p_version;
  if v_workflow is null then raise exception 'No such workflow version.'; end if;
  update public.workflow_versions set state = 'archived'
   where workflow_id = v_workflow and state = 'active';
  update public.workflow_versions
     set state = 'active', published_at = now(), published_by = auth.uid()
   where id = p_version;
end;
$function$;
