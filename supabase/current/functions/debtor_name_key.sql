-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- debtor_name_key(p_first text, p_surname text)
CREATE OR REPLACE FUNCTION public.debtor_name_key(p_first text, p_surname text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select lower(concat_ws(' ', p_first, p_surname, p_first))
$function$;
