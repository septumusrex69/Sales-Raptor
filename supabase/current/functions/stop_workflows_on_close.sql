-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- stop_workflows_on_close(p_account uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.stop_workflows_on_close(p_account uuid, p_reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_cancelled integer := 0;
begin
  -- THE SAME SHAPE AS workflow_exit_account AND DELIBERATELY NOT THE SAME FUNCTION. That one is
  -- the three things the DEBTOR does that make the next notice wrong -- a promise, a dispute,
  -- payment in full -- and its event list is held against workflow_exit_account's own by a check
  -- in both directions. Closing an account is the FIRM's doing and is a fourth reason; adding it
  -- to that list would have broken the pairing on correct code.
  with live as (
    select id from public.workflow_runs
     where account_id = p_account and state in ('running', 'held')
  ), killed as (
    update public.workflow_run_steps s set state = 'cancelled', note = p_reason
      from live where s.run_id = live.id and s.state in ('pending', 'held')
    returning s.id
  )
  select count(*) into v_cancelled from killed;

  update public.workflow_run_holds h
     set ended_on = public.raptor_today(),
         ended_reason = coalesce(h.ended_reason, p_reason)
    from public.workflow_runs r
   where h.run_id = r.id and r.account_id = p_account
     and r.state in ('running', 'held') and h.ended_on is null;

  update public.workflow_runs
     set state = 'left', left_reason = p_reason, left_at = public.raptor_now()
   where account_id = p_account and state in ('running', 'held');

  return v_cancelled;
end $function$;
