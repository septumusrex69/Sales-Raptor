-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_frozen_workflow()
CREATE OR REPLACE FUNCTION public.refuse_frozen_workflow()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v uuid := coalesce(new.version_id, old.version_id);
begin
  if not public.workflow_version_is_draft(v) then
    raise exception 'This workflow version is published. Take a draft of it before changing anything.'
      using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$function$;
