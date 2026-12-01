-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_trigger_change_when_frozen()
CREATE OR REPLACE FUNCTION public.refuse_trigger_change_when_frozen()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if old.state <> 'draft'
     and (new.trigger_kind is distinct from old.trigger_kind
          or new.trigger_note is distinct from old.trigger_note) then
    raise exception 'This workflow version is published. Take a draft of it before changing what starts it.'
      using errcode = 'check_violation';
  end if;
  if old.state <> 'draft' and new.day_unit is distinct from old.day_unit then
    raise exception 'This workflow version is published. Take a draft of it before changing what kind of day it counts in.'
      using errcode = 'check_violation';
  end if;
  return new;
end $function$;
