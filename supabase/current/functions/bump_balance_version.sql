-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- bump_balance_version(p_account uuid)
CREATE OR REPLACE FUNCTION public.bump_balance_version(p_account uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into public.account_balances (account_id, ledger_version)
  select p_account, 1 where exists (select 1 from public.debtor_accounts where id = p_account)
  on conflict (account_id) do update set ledger_version = public.account_balances.ledger_version + 1;
$function$;
