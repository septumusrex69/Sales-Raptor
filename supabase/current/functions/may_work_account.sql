-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- may_work_account(p_account uuid)
CREATE OR REPLACE FUNCTION public.may_work_account(p_account uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when me.role in ('Administrator', 'Call Centre Manager', 'Pre-legal Team Leader', 'Liaison', 'Liaison Manager') then true
    when me.role = 'Pre-legal Agent' then exists (
      select 1 from public.debtor_accounts a
      left join public.profiles holder on holder.id = a.assigned_to
      where a.id = p_account
        and (a.assigned_to is null or a.assigned_to = me.id
             or (me.team_id is not null and holder.team_id = me.team_id)))
    else false
  end
  from (select 1) one
  left join public.profiles me on me.id = auth.uid() and me.status is distinct from 'Inactive';
$function$;
