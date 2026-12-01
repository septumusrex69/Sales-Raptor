-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settle_account(p_account uuid, p_as text, p_reason text, p_note text)
CREATE OR REPLACE FUNCTION public.settle_account(p_account uuid, p_as text, p_reason text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.debtor_accounts%rowtype;
  v_why text := nullif(btrim(coalesce(p_reason, '')), '');
  v_liaison uuid;
  v_client text;
  v_task uuid;
begin
  -- SETTLED IS ITS OWN ENDING, NOT A KIND OF WRITE-OFF. Swordfish says "Settled by way of
  -- compromise" and the firm reads it as a third thing: the debtor paid something and both sides
  -- agreed that was the end of it. Folded into written_off it would read on every report as a debt
  -- nobody recovered, which is the opposite of what happened.
  if p_as not in ('paid_up', 'settled', 'written_off') then
    raise exception 'An account is settled as paid up, settled or written off. A withdrawal is its own thing.'
      using errcode = '22023';
  end if;
  -- ADMINISTRATORS AND THE CLIENT'S LIAISON, for every ending (S15; was finance.view for a write-off
  -- and payment.record for paid up).
  if not public.may_close_account(p_account) then
    raise exception 'Only an Administrator or this client''s liaison may close an account.' using errcode = '42501';
  end if;
  if v_why is null then
    raise exception 'Say why it is ending that way.' using errcode = '22023';
  end if;

  select * into v_a from public.debtor_accounts where id = p_account;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  if v_a.ended_as is not null then
    raise exception 'That account is already closed as %.', v_a.ended_as using errcode = '22023';
  end if;

  update public.debtor_accounts
     set ended_as = p_as, ended_on = public.raptor_today(), ended_reason = v_why,
         ended_note = nullif(btrim(coalesce(p_note, '')), ''),
         ended_by = auth.uid(), ended_at = public.raptor_now(),
         -- A CLOSED ACCOUNT IS NOT ALSO ON HOLD. Two states at once is what `book` exists to stop,
         -- and a hold left standing would put it back in the manager's review queue for ever.
         hold_reason = null, hold_review_on = null,
         -- AND ON NOBODY'S DESK: it is the firm's now, not the collector's (Stephan, S15).
         assigned_to = null
   where id = p_account;

  -- CLOSING STOPS EVERY SEQUENCE. A held run is stopped with the rest: it has not gone, and a
  -- section 129 sitting pending on a paid-up account is a notice one release away from a debtor
  -- who owes nothing.
  perform public.stop_workflows_on_close(p_account, 'The account was closed - ' || v_why);
  perform public.bureau_removal_task(p_account, p_as, v_why);

  -- AND THEN THE ONE THAT BELONGS TO A CLOSE (S15): the paid-up letter, or -- where the client agreed
  -- a settlement and it was paid -- the settlement letter. One or the other, never both: a debt settled
  -- for less is not "paid up", and the settlement letter is the one that says what was accepted.
  if p_as in ('paid_up', 'settled') then
    insert into public.workflow_runs (account_id, version_id, started_on, started_by)
    select p_account, v.id, public.raptor_today(), auth.uid()
      from public.workflow_versions v
     where v.state = 'active'
       and v.trigger_kind = case
             when p_as = 'settled' and exists (
               select 1 from public.account_settlements s where s.account_id = p_account and s.status = 'paid')
             then 'account_settled' else 'account_paid_up' end
       and not exists (select 1 from public.workflow_runs r where r.account_id = p_account and r.version_id = v.id);
  end if;

  if p_as = 'written_off' then
    -- THE LIAISON IS companies.account_owner_id. This read `companies.liaison`, a name column that is
    -- empty on every client, so the "tell the client" task was never once created. And not when the
    -- liaison is the one writing it off: they know.
    select c.name, c.account_owner_id into v_client, v_liaison
      from public.companies c
     where c.id = v_a.company_id;

    if v_liaison is not null and v_liaison is distinct from auth.uid() then
      insert into public.tasks (title, type, status, priority, owner_id, due_date, company_id,
                                related_to_label)
      values (
        'Tell ' || coalesce(v_client, 'the client') || ' that '
          || coalesce(v_a.case_number, 'an account') || ' was written off - ' || v_why,
        'Call', 'Not Started', 'Medium', v_liaison, public.raptor_today() + 1, v_a.company_id,
        coalesce(v_a.case_number, 'Account'))
      returning id into v_task;
    end if;
  end if;

  return v_task;
end $function$;
