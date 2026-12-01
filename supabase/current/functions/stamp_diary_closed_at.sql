-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- stamp_diary_closed_at()
CREATE OR REPLACE FUNCTION public.stamp_diary_closed_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if old.state = 'open' and new.state <> 'open' then
    new.closed_at := now();
  end if;
  return new;
end $function$;
