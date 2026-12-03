-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_take_draft(p_version uuid)
CREATE OR REPLACE FUNCTION public.workflow_take_draft(p_version uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_workflow uuid;
  v_next integer;
  v_draft uuid;
begin
  select workflow_id into v_workflow from public.workflow_versions where id = p_version;
  if v_workflow is null then raise exception 'No such workflow version.'; end if;

  select id into v_draft from public.workflow_versions
   where workflow_id = v_workflow and state = 'draft' limit 1;
  if v_draft is not null then return v_draft; end if;

  select coalesce(max(version), 0) + 1 into v_next
    from public.workflow_versions where workflow_id = v_workflow;

  insert into public.workflow_versions (
    workflow_id, version, state, created_by, trigger_kind, trigger_note, day_unit)
  select v_workflow, v_next, 'draft', auth.uid(), o.trigger_kind, o.trigger_note, o.day_unit
    from public.workflow_versions o where o.id = p_version
  returning id into v_draft;

  create temp table _phase_map (old uuid, new uuid) on commit drop;
  create temp table _node_map (old uuid, new uuid) on commit drop;

  insert into public.workflow_phases (version_id, ordinal, name, subtitle, from_day, to_day)
  select v_draft, ordinal, name, subtitle, from_day, to_day
    from public.workflow_phases where version_id = p_version order by ordinal;
  insert into _phase_map
  select o.id, n.id from public.workflow_phases o
    join public.workflow_phases n on n.version_id = v_draft and n.ordinal = o.ordinal
   where o.version_id = p_version;

  insert into public.workflow_nodes (
    version_id, phase_id, key, kind, label, description, day, deadline_days, deadline_unit,
    channel, template_id, template_company_id, after_minutes, needs_release,
    statutory, assign_to, x, y, ordinal, anchor, anchor_offset, anchor_unit)
  select v_draft, m.new, o.key, o.kind, o.label, o.description, o.day, o.deadline_days,
         o.deadline_unit, o.channel, o.template_id, o.template_company_id, o.after_minutes,
         o.needs_release, o.statutory, o.assign_to, o.x, o.y, o.ordinal,
         o.anchor, o.anchor_offset, o.anchor_unit
    from public.workflow_nodes o
    left join _phase_map m on m.old = o.phase_id
   where o.version_id = p_version;
  insert into _node_map
  select o.id, n.id from public.workflow_nodes o
    join public.workflow_nodes n on n.version_id = v_draft and n.key = o.key
   where o.version_id = p_version;

  insert into public.workflow_connections (version_id, from_node_id, to_node_id, to_workflow_id, label)
  select v_draft, f.new, t.new, o.to_workflow_id, o.label
    from public.workflow_connections o
    join _node_map f on f.old = o.from_node_id
    left join _node_map t on t.old = o.to_node_id
   where o.version_id = p_version;

  return v_draft;
end;
$function$;
