-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- may_write_account(p_account uuid)
CREATE OR REPLACE FUNCTION public.may_write_account(p_account uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.may_work_account(p_account)
      or public.may_load_accounts((select a.company_id from public.debtor_accounts a where a.id = p_account));
$function$;
