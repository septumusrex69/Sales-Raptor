-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- wa_number_key(p_number text)
CREATE OR REPLACE FUNCTION public.wa_number_key(p_number text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public'
AS $function$ select nullif(right(regexp_replace(coalesce(p_number, ''), '\D', '', 'g'), 9), '') $function$;
