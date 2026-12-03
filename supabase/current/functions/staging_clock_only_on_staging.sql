-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- staging_clock_only_on_staging()
CREATE OR REPLACE FUNCTION public.staging_clock_only_on_staging()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from public.deployment where kind = 'staging') then
    raise exception 'The staging clock exists on staging only.' using errcode = '42501';
  end if;
  return new;
end $function$;
