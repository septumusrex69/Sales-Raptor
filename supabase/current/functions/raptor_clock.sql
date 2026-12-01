-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- raptor_clock()
CREATE OR REPLACE FUNCTION public.raptor_clock()
 RETURNS TABLE(business_now timestamp with time zone, business_today date, real_now timestamp with time zone, real_today date, staging boolean, moved boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.raptor_now(), public.raptor_today(), now(), (now() at time zone 'Africa/Johannesburg')::date,
         exists (select 1 from public.deployment d where d.kind = 'staging'),
         exists (select 1 from public.deployment d where d.kind = 'staging')
           and exists (select 1 from public.staging_clock)
   where auth.uid() is not null or auth.role() = 'service_role'
$function$;
