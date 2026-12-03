-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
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
