-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_payover_run_sends()
CREATE OR REPLACE FUNCTION public.protect_payover_run_sends()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  raise exception 'A payover advice that was sent is kept exactly as it was sent. Send a revised one instead.'
    using errcode = '42501';
end $function$;
