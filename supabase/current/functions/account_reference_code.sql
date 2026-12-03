-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_reference_code(p_company uuid)
CREATE OR REPLACE FUNCTION public.account_reference_code(p_company uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select nullif(upper(btrim(coalesce(nullif(btrim(c.code), ''), p.code, ''))), '')
    from public.companies c
    left join public.companies p on p.id = c.parent_company_id
   where c.id = p_company
$function$;
