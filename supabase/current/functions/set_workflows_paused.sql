-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_workflows_paused(p_paused boolean)
CREATE OR REPLACE FUNCTION public.set_workflows_paused(p_paused boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.workflow_pauses%rowtype;
  v_today date := public.raptor_today();
begin
  if public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator may pause or resume the workflows.' using errcode = '42501';
  end if;
  select * into v from public.workflow_pauses where resumed_at is null for update;

  if p_paused then
    if found and v.ended_on is not null then
      raise exception 'The workflows are still being resumed. Finish resuming them first.';
    end if;
    if found then return v.id; end if;
    insert into public.workflow_pauses (started_on, started_at, started_by)
    values (v_today, public.raptor_now(), auth.uid())
    returning * into v;
    return v.id;
  end if;

  if not found then return null; end if;
  /* Pressed twice: the first press did all of this, and the dates are what is left. */
  if v.ended_on is not null then return v.id; end if;

  update public.workflow_pauses set ended_on = v_today, ended_by = auth.uid() where id = v.id;

  /* The debtor's dates do not move, so the ones that passed are not sent late. */
  update public.workflow_run_steps s
     set state = 'skipped',
         note = 'Skipped: this instalment date passed while the workflows were paused for the whole firm.'
    from public.workflow_nodes n, public.workflow_runs r
   where n.id = s.node_id and r.id = s.run_id
     and n.anchor = 'instalment'
     and s.state in ('pending', 'held')
     and r.state in ('running', 'held')
     and s.due_on >= v.started_on and s.due_on < v_today;

  /* From the later of the pause and the run's own start: a run that began during the pause lost only
     the days since it began. A pause that started and ended on one day lost nothing. */
  insert into public.workflow_run_holds (run_id, cause, cause_id, reason, started_on, ended_on, ended_reason, started_by)
  select r.id, 'firm_pause', v.id, 'Workflows were paused for the whole firm',
         greatest(v.started_on, r.started_on), v_today, 'Workflows resumed', v.started_by
    from public.workflow_runs r
   where r.state in ('running', 'held')
     and greatest(v.started_on, r.started_on) < v_today
     and not exists (select 1 from public.workflow_run_holds h where h.run_id = r.id and h.cause_id = v.id);
  return v.id;
end;
$function$;
