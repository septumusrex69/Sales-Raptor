-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- notification_respects_mute()
CREATE OR REPLACE FUNCTION public.notification_respects_mute()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if exists (select 1 from public.notification_preferences p
              where p.user_id = new.user_id and p.kind = public.notification_kind(new.type) and p.muted) then
    return null;
  end if;
  return new;
end $function$;
