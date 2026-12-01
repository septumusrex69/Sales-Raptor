-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- one_open_dispute_per_account()
CREATE OR REPLACE FUNCTION public.one_open_dispute_per_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  /* Only a dispute, only an open one, and only where there is an account to hold it. A query about
     a client's own sheet has no account, and an agent asking a team leader for help is not a
     debtor objecting -- neither starts a clock and neither is limited. */
  if new.kind <> 'dispute' or new.status = 'closed' or new.account_id is null then
    return new;
  end if;

  /* ALREADY OPEN ON THIS ACCOUNT BEFORE THIS WRITE: it is the one open dispute, being worked on.
     Only a row that is BECOMING open here -- an insert, a reopen, or a move onto another account
     -- is asking for a second clock. */
  if tg_op = 'UPDATE'
     and coalesce(old.status, '') <> 'closed'
     and old.account_id is not distinct from new.account_id then
    return new;
  end if;

  if exists (
    select 1 from public.account_queries q
     where q.account_id = new.account_id
       and q.kind = 'dispute'
       and q.status <> 'closed'
       and q.id <> new.id
  ) then
    /* THE SENTENCE IS THE POINT. It reaches the collector as it stands -- raiseQuery throws the
       database's own message -- so it says what to do instead rather than naming a constraint. */
    raise exception 'This account already has an open dispute. Add what the debtor is now saying to that one -- a debtor may dispute several things, but only in one dispute at a time.'
      using errcode = '23505';
  end if;

  return new;
end $function$;
