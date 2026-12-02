-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_account_status_event()
CREATE OR REPLACE FUNCTION public.record_account_status_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_note text;
begin
  if tg_op = 'INSERT' then
    insert into public.account_status_events
      (account_id, to_status, to_sub_status, to_book, changed_by, note)
    values (new.id, new.status, new.sub_status, new.book, auth.uid(), new.frozen_reason);
    return new;
  end if;

  -- `is distinct from` rather than <>, so a change to or from NULL counts. An account whose
  -- sub-status is cleared has moved, and <> would silently say it had not.
  --
  -- THE BOOK IS A THIRD THING THAT CAN MOVE ON ITS OWN. Putting an account on hold for a debt
  -- review or a written dispute sets hold_reason and leaves the Swordfish status exactly as it
  -- was, so a trigger watching only status would record nothing -- and the firm's rule is that
  -- moving between books ALWAYS records who, when and why.
  if new.status is distinct from old.status
     or new.sub_status is distinct from old.sub_status
     or new.book is distinct from old.book then

    -- THE REASON FOR THE MOVE BEING MADE, CHOSEN BY WHERE IT IS GOING. A flat coalesce put the
    -- hold's reason on the closing event -- an account held for a debt review and later settled
    -- read "Debt review withdrawn" against the day it closed, which is a sentence about the wrong
    -- decision standing in the history where the right one belongs.
    v_note := case new.book
      when 'closed'  then coalesce(new.ended_reason, new.ended_note)
      when 'on_hold' then coalesce(new.hold_note, new.hold_reason, new.frozen_reason)
      else coalesce(new.hold_note, new.frozen_reason)
    end;
    -- Falling back to what it is coming OFF, because a release clears the account's own reason
    -- before this runs and the event would otherwise say nothing at all.
    v_note := coalesce(v_note, old.hold_note, old.hold_reason, old.frozen_reason, old.ended_reason);

    insert into public.account_status_events
      (account_id, from_status, from_sub_status, to_status, to_sub_status,
       from_book, to_book, changed_by, note)
    values (
      new.id, old.status, old.sub_status, new.status, new.sub_status,
      old.book, new.book, auth.uid(), v_note);
  end if;
  return new;
end;
$function$;
