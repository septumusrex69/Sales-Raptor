-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- revive_promise_on_payment()
CREATE OR REPLACE FUNCTION public.revive_promise_on_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'defaulted' and new.instalments_kept > coalesce(old.instalments_kept, 0) then
    new.status := 'open';
  end if;
  return new;
end $function$;
