-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- profile_has_finance(p_user uuid)
CREATE OR REPLACE FUNCTION public.profile_has_finance(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select 'finance.view' = any(public.finance_held(p.role, p.grants, p.revokes, p.department_id))
                     from public.profiles p where p.id = p_user), false)
$function$;
