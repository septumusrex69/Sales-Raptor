-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_nothing_happened(p_account uuid)
CREATE OR REPLACE FUNCTION public.account_nothing_happened(p_account uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  /* Owner's rights, because account_payments is finance-only to read: asked as the caller, somebody without
     finance would count nought and be allowed to delete an account that holds money (S20 met this in the browser). */
  select not exists (select 1 from public.account_payments where account_id = p_account)
     and not exists (select 1 from public.promises_to_pay where account_id = p_account)
     and not exists (select 1 from public.account_documents where account_id = p_account)
     and not exists (select 1 from public.payover_run_lines where account_id = p_account)
     and not exists (select 1 from public.trust_creditor_entries where account_id = p_account)
$function$;
