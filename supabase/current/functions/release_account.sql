-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- release_account(p_account uuid, p_note text)
CREATE OR REPLACE FUNCTION public.release_account(p_account uuid, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.debtor_accounts%rowtype;
  v_why text := nullif(btrim(coalesce(p_note, '')), '');
  v_resumed integer := 0;
begin
  -- THE SAME TICK AS A FREEZE, and it fails CLOSED: has_capability is never NULL.
  if not public.has_capability('book.freeze') then
    raise exception 'Taking an account off hold is not yours to do.' using errcode = '42501';
  end if;
  if v_why is null then
    raise exception 'Say why it is coming back onto the active book.' using errcode = '22023';
  end if;
  select * into v_a from public.debtor_accounts where id = p_account;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  if v_a.book = 'active' then
    raise exception 'That account is already on the active book.' using errcode = '22023';
  end if;

  -- BOTH DOORS BACK, because an account reaches On hold two ways: a hold the firm placed, and the
  -- Frozen status it was imported with. Clearing one and not the other leaves the account exactly
  -- where it was with its reason gone, which is worse than refusing.
  update public.debtor_accounts
     set hold_reason = null, hold_note = v_why, hold_review_on = null,
         hold_since = null, hold_by = auth.uid(),
         frozen_reason = null, frozen_by = null, frozen_at = null, frozen_by_user = null,
         -- 'Active: Unfrozen' is the inherited vocabulary's word for an account coming back, and
         -- the status history now records where it came FROM, so the label need not.
         status = case when status ~~* 'Frozen%' then 'Active: Unfrozen' else status end,
         -- A CLOSED ACCOUNT RE-OPENS, and its closure is cleared rather than kept alongside -- two
         -- states at once is what `book` exists to stop.
         ended_as = null, ended_on = null, ended_reason = null, ended_note = null,
         ended_by = null, ended_at = null
   where id = p_account;

  -- WHAT WAS PAUSED BY THE HOLD, LET GO. A run held for a promise or a dispute stays held: those
  -- are the debtor's own doing and the hold ends when the promise or the dispute does.
  update public.workflow_run_holds h
     set ended_on = public.raptor_today(),
         ended_reason = coalesce(h.ended_reason, 'Back on the active book - ' || v_why)
    from public.workflow_runs r
   where h.run_id = r.id and r.account_id = p_account
     and h.cause = 'on_hold' and h.ended_on is null;
  get diagnostics v_resumed = row_count;

  update public.workflow_runs r set state = 'running'
   where r.account_id = p_account and r.state = 'held'
     and not exists (select 1 from public.workflow_run_holds h
                      where h.run_id = r.id and h.ended_on is null);

  return v_resumed;
end $function$;
