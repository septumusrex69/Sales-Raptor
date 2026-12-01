-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- accounts_needing_balance(p_limit integer, p_only_stale boolean)
CREATE OR REPLACE FUNCTION public.accounts_needing_balance(p_limit integer, p_only_stale boolean DEFAULT false)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select a.id
    from public.debtor_accounts a
    left join public.account_balances b on b.account_id = a.id
   where case when p_only_stale
              then b.to_settle is not null and b.computed_version is distinct from b.ledger_version
              else b.to_settle is null or b.computed_version is distinct from b.ledger_version
                   or b.as_at < public.raptor_today() end
   order by a.id
   limit greatest(p_limit, 0);
$function$;
