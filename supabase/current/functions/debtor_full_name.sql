-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- debtor_full_name(p_first text, p_second text, p_surname text)
CREATE OR REPLACE FUNCTION public.debtor_full_name(p_first text, p_second text, p_surname text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select coalesce(nullif(btrim(concat_ws(' ',
           nullif(btrim(coalesce(p_first, '')), ''),
           nullif(btrim(coalesce(p_second, '')), ''),
           nullif(btrim(coalesce(p_surname, '')), ''))), ''), 'Unnamed debtor')
$function$;
