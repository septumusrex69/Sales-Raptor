-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_hold_account(p_account_id uuid, p_cause text, p_reason text, p_cause_id uuid)
CREATE OR REPLACE FUNCTION public.workflow_hold_account(p_account_id uuid, p_cause text, p_reason text DEFAULT NULL::text, p_cause_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_held integer := 0;
  v_reason text;
begin
  v_reason := coalesce(p_reason, case p_cause
    when 'promise' then 'A promise to pay was made'
    when 'dispute' then 'A dispute was raised in writing'
    when 'settlement' then 'A settlement offer is with the client'
  end);
  if v_reason is null then
    raise exception 'Unknown workflow hold cause "%". It is one of promise, dispute, settlement.', p_cause;
  end if;
  with live as (
    select r.id from public.workflow_runs r
     join public.workflow_versions v on v.id = r.version_id
     where r.account_id = p_account_id
       and r.state = 'running'
       and not (p_cause in ('promise', 'settlement') and public.workflow_first_notice_pending(r.id))
       and (p_cause not in ('promise', 'settlement') or not exists (
         select 1 from public.workflow_run_holds h
          where h.run_id = r.id and h.cause = p_cause))
       and coalesce(v.trigger_kind <> case p_cause
         when 'promise' then 'promise_due'
         when 'dispute' then 'dispute_logged'
       end, true)
       and not (p_cause = 'settlement' and v.trigger_kind like 'settlement\_%')
  ), opened as (
    insert into public.workflow_run_holds (run_id, cause, cause_id, reason, started_by)
    select live.id, p_cause, p_cause_id, v_reason, auth.uid() from live
    on conflict do nothing
    returning run_id
  )
  update public.workflow_runs r
     set state = 'held'
    from opened
   where r.id = opened.run_id;

  get diagnostics v_held = row_count;
  return v_held;
end $function$;
