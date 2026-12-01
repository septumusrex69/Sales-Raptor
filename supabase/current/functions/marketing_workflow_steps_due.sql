-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_workflow_steps_due(p_today date)
CREATE OR REPLACE FUNCTION public.marketing_workflow_steps_due(p_today date DEFAULT raptor_today())
 RETURNS TABLE(step_id uuid, workflow_id uuid, step_position integer, campaign_id uuid, audience text, previous_campaign_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select s.id, s.workflow_id, s.position, s.campaign_id, s.audience, prev.campaign_id
    from public.marketing_workflow_steps s
    join public.marketing_workflows w on w.id = s.workflow_id and w.status = 'active'
    cross join lateral (
      select coalesce(
        (select p.campaign_id from public.marketing_workflow_steps p where p.workflow_id = s.workflow_id and p.position = s.position - 1),
        case when s.position = 1 then w.first_campaign_id end) as campaign_id
    ) prev
    join public.marketing_campaigns pc on pc.id = prev.campaign_id
   where s.run_at is null
     and pc.status = 'sent' and pc.finished_at is not null
     and (pc.finished_at at time zone 'Africa/Johannesburg')::date + s.wait_days <= p_today
   order by s.workflow_id, s.position
$function$;
