-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_supersede_run(p_run uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.workflow_supersede_run(p_run uuid, p_reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cancelled integer := 0;
  v_state text;
begin
  select state into v_state from public.workflow_runs where id = p_run;
  if v_state is null then
    raise exception 'That workflow run is not there.' using errcode = 'no_data_found';
  end if;
  /* IDEMPOTENT. A run already closed is left exactly as it was -- re-closing it would overwrite
     the reason it actually ended with, which on a run that exited on a promise is the record of
     why the firm stopped. */
  if v_state not in ('running', 'held') then return 0; end if;

  with killed as (
    update public.workflow_run_steps s
       set state = 'cancelled', note = p_reason
     where s.run_id = p_run and s.state in ('pending', 'held')
    returning s.id
  )
  select count(*) into v_cancelled from killed;

  update public.workflow_run_holds
     set ended_on = public.raptor_today(),
         ended_reason = coalesce(ended_reason, p_reason)
   where run_id = p_run and ended_on is null;

  update public.workflow_runs
     set state = 'left', left_reason = p_reason, left_at = public.raptor_now()
   where id = p_run;

  return v_cancelled;
end $function$;
