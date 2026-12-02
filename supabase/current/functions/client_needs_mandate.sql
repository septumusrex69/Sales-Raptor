-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_needs_mandate(p_company uuid)
CREATE OR REPLACE FUNCTION public.client_needs_mandate(p_company uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((
    select c.import_batch_id is null and c.mandate_signed_at is null
      from public.companies c where c.id = p_company
  ), false)
$function$;
