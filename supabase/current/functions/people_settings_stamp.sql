-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- people_settings_stamp()
CREATE OR REPLACE FUNCTION public.people_settings_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.updated_by := auth.uid();
  new.updated_at := public.raptor_now();
  if new.commission_start is distinct from old.commission_start then
    insert into public.people_setting_changes (setting, old_value, new_value, changed_by, changed_at)
    values ('commission_start', old.commission_start::text, new.commission_start::text, auth.uid(), public.raptor_now());
  end if;
  return new;
end $function$;
