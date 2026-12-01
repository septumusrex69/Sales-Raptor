-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- raptor_today()
CREATE OR REPLACE FUNCTION public.raptor_today()
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (select c.business_date from public.staging_clock c
      where exists (select 1 from public.deployment d where d.kind = 'staging')),
    (now() at time zone 'Africa/Johannesburg')::date)
$function$;
