-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_closed_diary_entries()
CREATE OR REPLACE FUNCTION public.protect_closed_diary_entries()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if old.state in ('done', 'moved') then
    -- Everything except the audit trail of the closing itself.
    new.account_id := old.account_id;
    new.owner_id   := old.owner_id;
    new.due_on     := old.due_on;
    new.kind       := old.kind;
    new.state      := old.state;
    new.source     := old.source;
    new.done_at    := old.done_at;
    new.done_by    := old.done_by;
    new.moved_at   := old.moved_at;
    new.moved_by   := old.moved_by;
  end if;
  return new;
end;
$function$;
