-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- stamp_promise_default()
CREATE OR REPLACE FUNCTION public.stamp_promise_default()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'defaulted' and coalesce(old.status, '') <> 'defaulted' then
    new.defaulted_at := public.raptor_now();
  elsif new.status = 'open' then
    new.defaulted_at := null;
  end if;
  return new;
end $function$;
