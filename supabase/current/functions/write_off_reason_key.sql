-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- write_off_reason_key(p_ended_as text, p_ended_reason text, p_write_off_reason text)
CREATE OR REPLACE FUNCTION public.write_off_reason_key(p_ended_as text, p_ended_reason text, p_write_off_reason text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case
    when p_ended_as = 'written_off' and nullif(btrim(coalesce(p_ended_reason, '')), '') is not null
      then 'raptor:' || lower(regexp_replace(btrim(p_ended_reason), '\s+', ' ', 'g'))
    when p_ended_as is null and nullif(btrim(coalesce(p_write_off_reason, '')), '') is not null
      then 'imported:' || lower(regexp_replace(btrim(p_write_off_reason), '\s+', ' ', 'g'))
    else 'none'
  end
$function$;
