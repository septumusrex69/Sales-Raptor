-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- may_assist_account(p_account uuid)
CREATE OR REPLACE FUNCTION public.may_assist_account(p_account uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.profiles me
    where me.id = auth.uid() and me.status is distinct from 'Inactive'
      and me.role in ('Administrator', 'Call Centre Manager', 'Pre-legal Team Leader', 'Pre-legal Agent', 'Liaison', 'Liaison Manager'))
    and exists (select 1 from public.debtor_accounts a where a.id = p_account);
$function$;
