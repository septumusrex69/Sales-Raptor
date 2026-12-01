-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_number_in(p_text text)
CREATE OR REPLACE FUNCTION public.payover_number_in(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select substring(upper(coalesce(p_text, '')) from 'PO-[A-Z0-9]+-[0-9]{4}(?:-[0-9]+)?')
$function$;
