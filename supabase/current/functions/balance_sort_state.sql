-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- balance_sort_state()
CREATE OR REPLACE FUNCTION public.balance_sort_state()
 RETURNS TABLE(out_of_date integer, oldest date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select count(*) filter (where b.to_settle is null or b.computed_version is distinct from b.ledger_version
                                or b.as_at < public.raptor_today())::integer,
         min(b.as_at)
    from public.debtor_accounts a
    left join public.account_balances b on b.account_id = a.id;
$function$;
