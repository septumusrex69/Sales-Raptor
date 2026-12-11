-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_step_not_served(p_step uuid, p_reason text, p_by uuid)
CREATE OR REPLACE FUNCTION public.workflow_step_not_served(p_step uuid, p_reason text, p_by uuid DEFAULT NULL::uuid)
 RETURNS TABLE(run_id uuid, account_id uuid, step_label text, already boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_run uuid; v_account uuid; v_state text; v_label text; v_already boolean;
begin
  select s.run_id, r.account_id, s.state, n.label, s.not_served_at is not null
    into v_run, v_account, v_state, v_label, v_already
  from public.workflow_run_steps s
  join public.workflow_runs r on r.id = s.run_id
  join public.workflow_nodes n on n.id = s.node_id
  where s.id = p_step;

  if v_run is null then
    raise exception 'That step is not there.' using errcode = 'no_data_found';
  end if;

  /* WHO IS ASKING (Raptor H22, the security audit). This runs as its owner, so without this any
     login -- a sales rep, a Read Only -- could mark a served section 129 as never delivered and
     unlock a second statutory sequence on the debt. The server (the bounce sweep) is the service
     role and passes; a person must be somebody who works accounts, and is recorded as THEMSELVES
     whatever p_by the browser sent. */
  if coalesce(current_setting('role', true), '') <> 'service_role' then
    if auth.uid() is null or not public.may_assist_account(v_account) then
      raise exception 'Only somebody who works accounts can mark a notice as never delivered.'
        using errcode = '42501';
    end if;
    p_by := auth.uid();
  end if;

  /* ONLY A NOTICE THAT ACTUALLY WENT OUT. A step that is pending or held has not been served on
     anybody, so there is nothing to say was never served -- and marking one would unlock a
     re-issue of a sequence that has not run. */
  if v_state <> 'sent' then
    raise exception 'That notice has not been sent, so it cannot be marked as never delivered.'
      using errcode = 'check_violation';
  end if;

  /* IDEMPOTENT. The morning sweep can meet the same bounce twice, and a second marking must not
     overwrite the first person's reason or re-announce it. */
  if v_already then
    return query select v_run, v_account, v_label, true;
    return;
  end if;

  update public.workflow_run_steps
     set not_served_at = public.raptor_now(), not_served_reason = p_reason, not_served_by = p_by
   where id = p_step;

  /*
   * AND THE RUN MAY BE ISSUED AGAIN. This is the whole purpose of the marking: the once-per-
   * account-and-version rule exists because two runs of a statutory sequence are two clocks on
   * one debt, and that reasoning assumes the first clock was valid. A notice that never reached
   * the debtor never started a good clock, so a fresh sequence is one clock, not two -- the same
   * argument the corrected-amount dispute already uses.
   */
  update public.workflow_runs set reissue_allowed = true where id = v_run;

  return query select v_run, v_account, v_label, false;
end $function$;
