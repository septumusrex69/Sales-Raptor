-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mandate_same(p_a text, p_b text)
CREATE OR REPLACE FUNCTION public.mandate_same(p_a text, p_b text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case when n.a = '' or n.b = '' then false else n.a = n.b end
    from (select regexp_replace(regexp_replace(lower(coalesce(p_a, '')), '[^a-z0-9]', '', 'g'), '^27(\d{9})$', '0\1') as a,
                 regexp_replace(regexp_replace(lower(coalesce(p_b, '')), '[^a-z0-9]', '', 'g'), '^27(\d{9})$', '0\1') as b) n;
$function$;
