-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leads_stamp_status_change()
CREATE OR REPLACE FUNCTION public.leads_stamp_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' then
    new.status_changed_at := coalesce(new.created_at, public.raptor_now());
  elsif new.status is distinct from old.status then
    new.status_changed_at := public.raptor_now();
  else
    new.status_changed_at := old.status_changed_at;
  end if;
  return new;
end $function$;
