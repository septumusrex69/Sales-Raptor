-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_exit_account(p_account_id uuid, p_event text, p_reason text)
CREATE OR REPLACE FUNCTION public.workflow_exit_account(p_account_id uuid, p_event text, p_reason text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text;
  v_cancelled integer := 0;
begin
  -- The firm's three, in their words. Checked here rather than by a column constraint because the
  -- caller passes a name, and an unknown one is a bug in the caller that must not pass silently.
  v_reason := coalesce(p_reason, case p_event
    when 'promise'      then 'A promise to pay was made'
    when 'dispute'      then 'A dispute was raised'
    when 'paid_in_full' then 'The account was paid in full'
  end);
  if v_reason is null then
    raise exception 'Unknown workflow exit event "%". It is one of promise, dispute, paid_in_full.', p_event;
  end if;

  -- ONLY WHAT HAS NOT HAPPENED YET, which is cancelRemaining's rule and the reason it is written
  -- down twice: a step that was SENT stays sent. It is the record of a notice that reached a
  -- debtor, and rewriting it would be rewriting the file an attorney reads eighteen months later.
  --
  -- A HELD step is cancelled with the rest. It has not gone, and leaving it sitting on a
  -- collector's list is exactly how a section 129 goes out three weeks after the debtor agreed to
  -- pay.
  with live as (
    select id from public.workflow_runs
     where account_id = p_account_id and state in ('running', 'held')
  ), killed as (
    update public.workflow_run_steps s
       set state = 'cancelled', note = v_reason
      from live
     where s.run_id = live.id and s.state in ('pending', 'held')
    returning s.id
  )
  select count(*) into v_cancelled from killed;

  /* The pause is over because the sequence is over. Left open it reads as a run still waiting
     to be let go, and the clock would keep counting days against something that will never
     send again. */
  update public.workflow_run_holds h
     set ended_on = public.raptor_today(),
         ended_reason = coalesce(h.ended_reason, 'The sequence ended')
    from public.workflow_runs r
   where h.run_id = r.id
     and r.account_id = p_account_id
     and r.state in ('running', 'held')
     and h.ended_on is null;

  update public.workflow_runs
     set state = 'left', left_reason = v_reason, left_at = public.raptor_now()
   where account_id = p_account_id and state in ('running', 'held');

  return v_cancelled;
end $function$;
