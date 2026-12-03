-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payment_out_reference(p_kind text, p_code text)
CREATE OR REPLACE FUNCTION public.payment_out_reference(p_kind text, p_code text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case when nullif(btrim(coalesce(p_code, '')), '') is null then null
              else 'BF ' || upper(btrim(p_code)) end
$function$;
