-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- raptor_now()
CREATE OR REPLACE FUNCTION public.raptor_now()
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when exists (select 1 from public.deployment d where d.kind = 'staging')
     and exists (select 1 from public.staging_clock)
    then ((select c.business_date from public.staging_clock c)
          + (now() at time zone 'Africa/Johannesburg')::time)::timestamp at time zone 'Africa/Johannesburg'
    else now()
  end
$function$;
