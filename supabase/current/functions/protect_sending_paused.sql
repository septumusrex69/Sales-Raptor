-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_sending_paused()
CREATE OR REPLACE FUNCTION public.protect_sending_paused()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if (new.sending_paused_at, new.sending_paused_by) is distinct from (old.sending_paused_at, old.sending_paused_by)
     and coalesce(current_setting('raptor.sending_paused', true), '') <> 'on' then
    new.sending_paused_at := old.sending_paused_at;
    new.sending_paused_by := old.sending_paused_by;
  end if;
  return new;
end;
$function$;
