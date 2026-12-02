-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- money_position(p_account uuid)
CREATE OR REPLACE FUNCTION public.money_position(p_account uuid DEFAULT NULL::uuid)
 RETURNS SETOF account_money_position
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from public.account_money_position
   where public.has_capability('finance.view')
     and (p_account is null or account_id = p_account)
$function$;
