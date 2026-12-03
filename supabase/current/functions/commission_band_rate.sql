-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- commission_band_rate(p_bands jsonb, p_capital numeric)
CREATE OR REPLACE FUNCTION public.commission_band_rate(p_bands jsonb, p_capital numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select (b->>'rate')::numeric
    from jsonb_array_elements(p_bands) with ordinality t(b, n)
   where p_capital is not null
     and (b->>'upTo' is null or p_capital <= (b->>'upTo')::numeric)
   order by n
   limit 1
$function$;
