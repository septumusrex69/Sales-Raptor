-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_resume_account(p_account_id uuid, p_reason text, p_cause text)
CREATE OR REPLACE FUNCTION public.workflow_resume_account(p_account_id uuid, p_reason text DEFAULT NULL::text, p_cause text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_resumed integer := 0;
begin
  /*
   * TWO SEQUENCES WHOSE WHOLE SUBJECT CAN STOP EXISTING, ENDED HERE BEFORE ANYTHING IS LET GO.
   *
   * A PROMISE SEQUENCE WITH NO LIVE ARRANGEMENT. The firm: "there's no active PTP on here, but the
   * workflow is running a PTP." Its confirmation, its reminder two days before and its message on
   * the day are all about an undertaking that no longer exists.
   *
   * AN INVITATION NOBODY IS WAITING ON. The alleged sequence asks the debtor to put the dispute in
   * writing and ends by deeming it undisputed. Once the dispute is answered, or once the writing
   * has arrived, there is nothing left to wait for -- and that notice reaching a debtor whose
   * dispute is on the firm's desk is the worst thing either sequence can do.
   *
   * ENDED, NOT LEFT HELD: a held run is one somebody is expected to release later, and these must
   * never go again. And it runs on EVERY resume rather than only the event that caused it, so an
   * order of events nobody has thought of heals instead of sending.
   */
  with dead as (
    select r.id, 'The arrangement is no longer live'::text as why
      from public.workflow_runs r
      join public.workflow_versions v on v.id = r.version_id
     where r.account_id = p_account_id
       and r.state in ('running', 'held')
       and v.trigger_kind = 'promise_due'
       /* LIVE MEANS open OR defaulted, the rule ptpSchedule applies to every notice merged on this
          account. Cancelled, kept and broken are one answer: no undertaking is left. */
       and not exists (
         select 1 from public.promises_to_pay p
          where p.account_id = p_account_id and p.status in ('open', 'defaulted')
       )
    union all
    select r.id, 'Nobody is waiting for this dispute in writing'::text
      from public.workflow_runs r
      join public.workflow_versions v on v.id = r.version_id
     where r.account_id = p_account_id
       and r.state in ('running', 'held')
       and v.trigger_kind = 'dispute_alleged'
       /* ALIVE ONLY WHILE AN OPEN DISPUTE IS STILL BEING WAITED FOR IN WRITING. Closed, or already
          in writing, and the invitation has been answered one way or the other. */
       and not exists (
         select 1 from public.account_queries q
          where q.account_id = p_account_id
            and q.kind = 'dispute'
            and q.status <> 'closed'
            and not coalesce(q.in_writing, false)
            and q.received_on is null
       )
  ), killed as (
    /* A SENT STEP STAYS SENT: it is the record of a message that reached a debtor. */
    update public.workflow_run_steps s
       set state = 'cancelled', note = dead.why
      from dead
     where s.run_id = dead.id and s.state in ('pending', 'held')
     returning s.id
  ), closed as (
    update public.workflow_run_holds h
       set ended_on = public.raptor_today(),
           ended_reason = dead.why
      from dead
     where h.run_id = dead.id and h.ended_on is null
     returning h.id
  )
  update public.workflow_runs r
     set state = 'left', left_reason = dead.why, left_at = public.raptor_now()
    from dead
   where r.id = dead.id;

  /*
   * ONLY THE HOLDS THIS EVENT IS ABOUT.
   *
   * This closed every open hold on the account whatever had caused it, so a dispute being answered
   * released a run that a PROMISE had stopped -- and the section 129 went on demanding payment
   * from a debtor who had an arrangement the firm had accepted.
   *
   * NULL MEANS EVERY CAUSE, and it is not a loophole: that is a person pressing Resume, who is
   * looking at the account and deciding it may go on. The triggers all name their cause.
   */
  update public.workflow_run_holds h
     set ended_on = public.raptor_today(),
         ended_reason = coalesce(p_reason, 'Resumed')
    from public.workflow_runs r
   where h.run_id = r.id
     and r.account_id = p_account_id
     and r.state = 'held'
     and h.ended_on is null
     and (p_cause is null or h.cause = p_cause);

  /*
   * AND A RUN GOES ONLY WHERE NOTHING ELSE IS STILL HOLDING IT.
   *
   * CLOSE THE HOLD FIRST, THEN LET THE RUN GO -- in this order because the hold's ended_on is what
   * the app adds up to move the remaining steps: a run set running with its hold still open would
   * be a sequence whose clock never restarted, and the next morning's sweep would send the step it
   * was paused on.
   */
  update public.workflow_runs r
     set state = 'running'
   where r.account_id = p_account_id
     and r.state = 'held'
     and not exists (
       select 1 from public.workflow_run_holds h
        where h.run_id = r.id and h.ended_on is null
     );

  get diagnostics v_resumed = row_count;
  return v_resumed;
end $function$;
