-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_approvers(p_user uuid)
CREATE OR REPLACE FUNCTION public.leave_approvers(p_user uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select a.id
    from public.profiles a
    join public.profiles them on them.id = p_user
   where a.id <> p_user
     and a.status = 'Active'
     and ((a.role in ('Pre-legal Team Leader', 'Liaison Manager', 'Sales Manager')
           and a.team_id is not null and them.team_id = a.team_id)
       or (a.role = 'Call Centre Manager'
           and them.role in ('Call Centre Manager', 'Pre-legal Team Leader', 'Pre-legal Agent'))
       or a.id = any (coalesce((select s.also_approvers from public.leave_settings s where s.id), '{}'::uuid[])))
$function$;
