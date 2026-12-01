-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_start_on_dispute()
CREATE OR REPLACE FUNCTION public.workflow_start_on_dispute()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_kind text;
begin
  if new.kind <> 'dispute' or new.account_id is null then
    return new;
  end if;

  /*
   * WHICH SEQUENCE ANSWERS THIS DISPUTE, decided by the one fact that separates them: have we got
   * it in writing? `in_writing` and `received_on` are the same answer from two directions -- the
   * box sets both -- and either one on its own is enough here, because a row carrying only one of
   * them is a row somebody wrote by hand and it still means the dispute arrived.
   */
  v_kind := case when new.in_writing or new.received_on is not null
    then 'dispute_logged' else 'dispute_alleged' end;

  /*
   * ON AN UPDATE, ONLY WHEN THE ANSWER HAS CHANGED. A dispute is edited for a dozen reasons -- an
   * owner, a chase date, a category -- and a sequence started on every one of them would be a
   * second acknowledgement to the debtor for a field nobody changed.
   *
   * THIS BRANCH IS ABOUT EDIT NOISE AND NOTHING ELSE. Ending the invitation used to live inside it
   * and so never ran on an INSERT -- see the header: a dispute that arrives already in writing left
   * the deemed-undisputed sequence running.
   */
  if tg_op = 'UPDATE' then
    if v_kind <> 'dispute_logged' then return new; end if;
    if coalesce(old.in_writing, false) or old.received_on is not null then return new; end if;
  end if;

  /*
   * AND THE INVITATION IS OVER, HOWEVER THE WRITING GOT HERE. The alleged sequence exists to ask
   * for the dispute in writing and, if nothing comes, to send the deemed-undisputed notice. It has
   * come. A SENT STEP STAYS SENT, as everywhere: it is the record of a notice that reached a
   * debtor. Its holds are closed with it, or the run is left carrying one nothing will ever lift.
   */
  if v_kind = 'dispute_logged' then
    with live as (
      select r.id from public.workflow_runs r
        join public.workflow_versions v on v.id = r.version_id
       where r.account_id = new.account_id
         and r.state in ('running', 'held')
         and v.trigger_kind = 'dispute_alleged'
    ), killed as (
      update public.workflow_run_steps s
         set state = 'cancelled', note = 'The dispute was received in writing'
        from live
       where s.run_id = live.id and s.state in ('pending', 'held')
       returning s.id
    ), closed as (
      update public.workflow_run_holds h
         set ended_on = public.raptor_today(),
             ended_reason = 'The dispute was received in writing'
        from live
       where h.run_id = live.id and h.ended_on is null
       returning h.id
    )
    update public.workflow_runs r
       set state = 'left', left_reason = 'The dispute was received in writing', left_at = public.raptor_now()
      from live
     where r.id = live.id;
  end if;

  insert into public.workflow_runs (account_id, version_id, started_on, started_by)
  select new.account_id, v.id, public.raptor_today(), new.raised_by
    from public.workflow_versions v
   where v.state = 'active'
     and v.trigger_kind = v_kind
     and not exists (
       select 1 from public.workflow_runs r
        where r.account_id = new.account_id
          and r.version_id = v.id
          and r.state in ('running', 'held')
     );

  return new;
end $function$;
