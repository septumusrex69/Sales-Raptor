-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_client_business_receipt()
CREATE OR REPLACE FUNCTION public.protect_client_business_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  raise exception 'A client''s payment, once recorded, is not changed. Record a correction instead.'
    using errcode = '42501';
end $function$;
