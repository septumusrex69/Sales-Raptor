-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_on_dispute_answered()
CREATE OR REPLACE FUNCTION public.workflow_on_dispute_answered()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_upheld boolean;
begin
  if new.kind <> 'dispute' then return new; end if;

  if new.in_writing and not coalesce(old.in_writing, false) and new.status <> 'closed' then
    perform public.workflow_hold_account(
      new.account_id, 'dispute', 'A dispute was raised in writing', new.id);
    return new;
  end if;

  if new.status <> 'closed' or coalesce(old.status, '') = 'closed' then return new; end if;

  v_upheld := new.outcome in ('valid', 'partly_valid');

  /*
   * THE SEQUENCE CARRIES ON unless the debt itself has gone. Not upheld; upheld with nothing
   * changed; upheld with the amount corrected -- in every one of those the debtor was in default
   * and was told so, which is what the notice had to do. The next notice quotes the corrected
   * balance because every template merges it live.
   *
   * AN UPHELD DISPUTE WITH NO EFFECT RECORDED resumes too: that is the safe direction, and where
   * the disputes answered before this column existed land.
   */
  if not v_upheld
     or coalesce(new.outcome_effect, 'no_change') in ('no_change', 'amount_changed') then
    /* 'dispute' ONLY: answering the objection says nothing about a promise the debtor has made,
       and a section 129 carrying on over a live arrangement is the firm contradicting itself. */
    perform public.workflow_resume_account(new.account_id, 'dispute_closed', 'dispute');
    return new;
  end if;

  if new.outcome_effect = 'withdrawn' then
    perform public.workflow_exit_account(
      new.account_id, 'dispute', 'The client took the account back');
    return new;
  end if;

  /*
   * no_longer_in_arrears: the correction means there was no default to demand remedy of, so the
   * notice asked for something that was not owed. It ends -- and it is marked re-issuable,
   * because if this debtor falls into default later the firm needs a fresh section 129 and the
   * once-per-account rule would otherwise refuse one for ever.
   */
  perform public.workflow_exit_account(
    new.account_id, 'dispute', 'The account was not in arrears, so the demand fell away');
  update public.workflow_runs
     set reissue_allowed = true
   where account_id = new.account_id
     and state = 'left'
     and left_reason = 'The account was not in arrears, so the demand fell away';
  return new;
end $function$;
