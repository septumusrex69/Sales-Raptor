-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- hold_account(p_account uuid, p_reason text, p_review_on date, p_note text)
CREATE OR REPLACE FUNCTION public.hold_account(p_account uuid, p_reason text, p_review_on date, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.debtor_accounts%rowtype;
  v_why text := nullif(btrim(coalesce(p_note, '')), '');
  v_paused integer := 0;
begin
  -- THE SAME TICK AS A FREEZE, because it is the same decision: stop work on an account, usually
  -- at a client's or a debt counsellor's say-so. `has_capability` cannot return NULL, so this
  -- fails CLOSED with no session -- which `current_user_role() <> 'x'` would not.
  if not public.has_capability('book.freeze') then
    raise exception 'Putting an account on hold is not yours to do.' using errcode = '42501';
  end if;

  select * into v_a from public.debtor_accounts where id = p_account;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  if v_a.book = 'closed' then
    raise exception 'That account is closed. Re-open it before putting it on hold.' using errcode = '22023';
  end if;
  if p_review_on is null then
    raise exception 'An account on hold needs a date to come back and look at it.' using errcode = '22023';
  end if;
  if v_why is null then
    raise exception 'Say why it is going on hold.' using errcode = '22023';
  end if;

  update public.debtor_accounts
     set hold_reason = p_reason, hold_note = v_why, hold_review_on = p_review_on,
         hold_since = public.raptor_now(), hold_by = auth.uid()
   where id = p_account;

  -- PAUSED AT THE NODE IT HAD REACHED, NOT CANCELLED. A hold is a decision to wait; the three
  -- things that take an account OUT of a workflow are a promise, a dispute and payment in full,
  -- and none of them is this. Same mechanism the promise hold uses, so one resume path serves all.
  insert into public.workflow_run_holds (run_id, cause, cause_id, reason, started_by)
  select r.id, 'on_hold', p_account,
         'On hold: ' || p_reason || ' - ' || v_why, auth.uid()
    from public.workflow_runs r
   where r.account_id = p_account and r.state = 'running';
  get diagnostics v_paused = row_count;

  update public.workflow_runs set state = 'held'
   where account_id = p_account and state = 'running';

  return v_paused;
end $function$;
