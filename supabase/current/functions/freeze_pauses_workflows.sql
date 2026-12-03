-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- freeze_pauses_workflows()
CREATE OR REPLACE FUNCTION public.freeze_pauses_workflows()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_was boolean := coalesce(old.status, '') ilike 'Frozen%';
  v_is  boolean := coalesce(new.status, '') ilike 'Frozen%';
begin
  if v_is and not v_was then
    -- ON CONFLICT DO NOTHING: a run has one open hold at a time, and a run that is 'running' has
    -- none, so this is belt and braces against a row somebody left in a state nobody planned.
    with opened as (
      insert into public.workflow_run_holds (run_id, cause, cause_id, reason, started_by)
      select r.id, 'frozen', new.id,
             'Frozen' || coalesce(': ' || nullif(btrim(new.frozen_reason), ''), ''), auth.uid()
        from public.workflow_runs r
       where r.account_id = new.id and r.state = 'running'
      on conflict do nothing
      returning run_id
    )
    update public.workflow_runs r set state = 'held'
      from opened where r.id = opened.run_id;

  elsif v_was and not v_is then
    if new.hold_reason is not null then
      -- UNFROZEN AND STILL ON HOLD. The firm placed a hold as well, and that one has its own way
      -- back (release_account). The pause is handed to it rather than ended, or taking the freeze
      -- off would restart notices on an account the firm has said to wait on.
      update public.workflow_run_holds h
         set cause = 'on_hold'
        from public.workflow_runs r
       where h.run_id = r.id and r.account_id = new.id
         and h.cause = 'frozen' and h.ended_on is null;
    else
      -- CLOSE THE HOLD FIRST, THEN LET THE RUN GO: the hold's ended_on is what moves the steps
      -- still to come, and a run set running with its hold open would send the step it stopped on.
      update public.workflow_run_holds h
         set ended_on = public.raptor_today(),
             ended_reason = coalesce(h.ended_reason, 'No longer frozen')
        from public.workflow_runs r
       where h.run_id = r.id and r.account_id = new.id
         and h.cause = 'frozen' and h.ended_on is null;

      -- AND ONLY WHERE NOTHING ELSE IS HOLDING IT. A run a promise or a dispute stopped stays
      -- stopped; those end when the promise or the dispute does.
      update public.workflow_runs r set state = 'running'
       where r.account_id = new.id and r.state = 'held'
         and not exists (select 1 from public.workflow_run_holds h
                          where h.run_id = r.id and h.ended_on is null);
    end if;
  end if;
  return new;
end $function$;
