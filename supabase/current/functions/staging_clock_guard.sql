-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- staging_clock_guard()
CREATE OR REPLACE FUNCTION public.staging_clock_guard()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from public.deployment where kind = 'staging') then
    raise exception 'The staging clock exists on staging only.' using errcode = '42501';
  end if;
  if public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator may move the staging clock.' using errcode = '42501';
  end if;
end $function$;
