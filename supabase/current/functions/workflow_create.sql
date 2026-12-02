-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_create(p_name text, p_description text, p_domain text, p_trigger text)
CREATE OR REPLACE FUNCTION public.workflow_create(p_name text, p_description text, p_domain text, p_trigger text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_key text;
  v_workflow uuid;
  v_version uuid;
begin
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'A workflow needs a name somebody can read.';
  end if;
  v_key := left(regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'), 40);
  v_key := btrim(v_key, '-');
  if v_key = '' then v_key := 'workflow'; end if;
  v_key := v_key || '-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS');

  insert into public.workflows (key, name, description, domain, created_by)
  values (v_key, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''),
          coalesce(p_domain, 'collections'), auth.uid())
  returning id into v_workflow;

  insert into public.workflow_versions (
    workflow_id, version, state, created_by, trigger_kind)
  values (v_workflow, 1, 'draft', auth.uid(), coalesce(p_trigger, 'by_hand'))
  returning id into v_version;

  insert into public.workflow_phases (version_id, ordinal, name, subtitle, from_day, to_day)
  values (v_version, 1, 'Phase 1', null, 0, 30);

  return v_workflow;
end;
$function$;
