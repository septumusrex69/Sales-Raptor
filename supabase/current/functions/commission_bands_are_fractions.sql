-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- commission_bands_are_fractions(bands jsonb)
CREATE OR REPLACE FUNCTION public.commission_bands_are_fractions(bands jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select bands is null or not exists (
    select 1 from jsonb_array_elements(bands) b
     where (b->>'rate') is null
        or (b->>'rate')::numeric < 0
        or (b->>'rate')::numeric > 1
  )
$function$;
