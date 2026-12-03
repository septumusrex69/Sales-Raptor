-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- fee_stands(p_cancelled_at date, p_legacy_name text)
CREATE OR REPLACE FUNCTION public.fee_stands(p_cancelled_at date, p_legacy_name text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select p_cancelled_at is null
      or lower(btrim(coalesce(p_legacy_name, ''))) = 'promise to pay'
$function$;
