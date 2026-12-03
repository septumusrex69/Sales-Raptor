-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- all_capabilities()
CREATE OR REPLACE FUNCTION public.all_capabilities()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select public.role_capabilities('Administrator') || array['business.income', 'people.pay', 'raptor.boss']
$function$;
