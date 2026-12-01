-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_account_desk_change()
CREATE OR REPLACE FUNCTION public.record_account_desk_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- `is distinct from` rather than <>, so a move to or from NULL (unallocated) is recorded. With
  -- <> those two transitions are silently dropped -- exactly the ones a team leader performs
  -- when somebody leaves.
  if tg_op = 'INSERT' or (new.assigned_to is distinct from old.assigned_to) then
    insert into public.account_desk_history (account_id, user_id, effective_from, source, changed_by)
    values (new.id, new.assigned_to,
            -- AN ACCOUNT IMPORTED ONTO ITS SWORDFISH CLERK'S DESK HAS BEEN THEIRS SINCE IT WAS LOADED,
            -- not since the import: the receipts already in the month are their work, and dated from
            -- now() they belonged to nobody (the firm, 8 Oct: the clerks could not see it under
            -- their names). The same assumption the original backfill made, from the handover date,
            -- on the firm's own day (SAST midnight, or a payment early that morning falls before it).
            case when tg_op = 'INSERT' and new.import_batch_id is not null
                      and new.assigned_to is not null and new.handover_date is not null
                 then least(public.raptor_now(), new.handover_date::timestamp at time zone 'Africa/Johannesburg')
                 else public.raptor_now() end,
            case when tg_op = 'INSERT' then 'import' else 'change' end, auth.uid());
  end if;
  return new;
end;
$function$;
