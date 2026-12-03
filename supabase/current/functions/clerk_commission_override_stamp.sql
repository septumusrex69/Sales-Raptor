-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- clerk_commission_override_stamp()
CREATE OR REPLACE FUNCTION public.clerk_commission_override_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.set_by := auth.uid();
  new.set_at := public.raptor_now();
  new.reason := btrim(new.reason);
  return new;
end $function$;
