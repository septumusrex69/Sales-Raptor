-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- role_department(p_role text)
CREATE OR REPLACE FUNCTION public.role_department(p_role text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case p_role
    when 'Administrator' then 'Administration'
    when 'Sales Manager' then 'Sales'
    when 'Sales Representative' then 'Sales'
    when 'Liaison Manager' then 'Communications'
    when 'Liaison' then 'Communications'
    when 'Call Centre Manager' then 'Call centre'
    when 'Pre-legal Team Leader' then 'Call centre'
    when 'Pre-legal Agent' then 'Call centre'
    else null end
$function$;
