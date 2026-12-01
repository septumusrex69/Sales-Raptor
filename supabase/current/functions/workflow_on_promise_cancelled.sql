-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_on_promise_cancelled()
CREATE OR REPLACE FUNCTION public.workflow_on_promise_cancelled()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text;
begin
  if new.status <> 'cancelled' or coalesce(old.status, '') = 'cancelled' then
    return new;
  end if;

  v_reason := 'The arrangement was cancelled'
    || case new.cancel_cause
         when 'disputed' then ': the debtor disputes the account'
         when 'refusing' then ': the debtor will not pay'
         when 'replaced' then ': it is being recorded again'
         else ''
       end;

  /*
   * ONE: THE ARRANGEMENT'S OWN SEQUENCE STOPS.
   *
   * Not workflow_exit_account, which ends EVERY live run on the account -- including the section
   * 129 this is about to release. Only the sequence whose whole subject is the arrangement: its
   * reminder, its payment-day message and its receipt are about an undertaking that no longer
   * exists, and the firm watched one go on running after they cancelled.
   *
   * MATCHED ON THE VERSION'S TRIGGER, the same way workflow_hold_account decides which run not to
   * hold: "this version exists to answer exactly this event" is a fact about the workflow, where
   * "started recently" is a guess about clocks.
   *
   * AND A SENT STEP STAYS SENT. The confirmation reached the debtor; rewriting it would be
   * rewriting the file an attorney reads eighteen months later.
   */
  with live as (
    select r.id from public.workflow_runs r
      join public.workflow_versions v on v.id = r.version_id
     where r.account_id = new.account_id
       and r.state in ('running', 'held')
       and v.trigger_kind = 'promise_due'
  ), killed as (
    update public.workflow_run_steps s
       set state = 'cancelled', note = v_reason
      from live
     where s.run_id = live.id and s.state in ('pending', 'held')
     returning s.id
  )
  update public.workflow_runs r
     set state = 'left', left_reason = v_reason, left_at = public.raptor_now()
    from live
   where r.id = live.id;

  /*
   * TWO: AND THE SEQUENCE THE PROMISE WAS HOLDING.
   *
   * RELEASED WHENEVER THE PROMISE IS GENUINELY GONE, which is both of the firm's cases: a debtor
   * who disputes and a debtor who will not pay are each a reason for the collection sequence to
   * go on -- the dispute will stop it again on its own terms if it is in writing, which is the
   * firm's rule and not this one's business.
   *
   * KEPT ONLY FOR A REPLACEMENT, and that exception is the whole reason the third cause exists.
   * See the note at the top: a promise may hold a run once per run ever, so releasing here and
   * letting the corrected arrangement re-capture would leave a section 129 running against a
   * debtor who is paying.
   */
  if new.cancel_cause is distinct from 'replaced' then
    perform public.workflow_resume_account(new.account_id, v_reason, 'promise');
  end if;

  return new;
end $function$;
