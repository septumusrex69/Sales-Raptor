-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_visible(p_user uuid)
CREATE OR REPLACE FUNCTION public.leave_visible(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select p_user = auth.uid()
      or public.has_capability('people.leave')
      or public.has_capability('people.pay')
      or exists (
        select 1
          from public.profiles me
          join public.profiles them on them.id = p_user
         where me.id = auth.uid()
           and ((me.role in ('Pre-legal Team Leader', 'Liaison Manager', 'Sales Manager')
                 and me.team_id is not null and them.team_id = me.team_id)
             or (me.role = 'Call Centre Manager'
                 and them.role in ('Call Centre Manager', 'Pre-legal Team Leader', 'Pre-legal Agent'))))
$function$;
