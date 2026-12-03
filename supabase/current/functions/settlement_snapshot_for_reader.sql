-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_snapshot_for_reader(p_account uuid)
CREATE OR REPLACE FUNCTION public.settlement_snapshot_for_reader(p_account uuid)
 RETURNS TABLE(capital numeric, interest numeric, costs numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from public.settlement_snapshot(p_account) where auth.uid() is not null
$function$;
