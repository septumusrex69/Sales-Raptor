-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_may_approve(p_user uuid)
CREATE OR REPLACE FUNCTION public.leave_may_approve(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select auth.uid() is not null and auth.uid() <> p_user
     and exists (select 1 from public.leave_approvers(p_user) a where a = auth.uid())
$function$;
