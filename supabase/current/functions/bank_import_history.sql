-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- bank_import_history()
CREATE OR REPLACE FUNCTION public.bank_import_history()
 RETURNS TABLE(bank_account text, bank_account_label text, first_txn date, last_txn date, lines bigint, allocated bigint, unallocated bigint, debits bigint, received numeric, paid_out numeric, last_import timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.bank_account, max(l.bank_account_label),
         min(l.txn_date), max(l.txn_date), count(*),
         count(*) filter (where l.status = 'allocated'),
         count(*) filter (where l.status = 'unallocated'),
         count(*) filter (where l.direction = 'debit'),
         coalesce(sum(l.amount) filter (where l.direction = 'credit'), 0),
         coalesce(abs(sum(l.amount) filter (where l.direction = 'debit')), 0),
         max(l.imported_at)
    from public.bank_statement_lines l
   where public.has_capability('finance.view')
   group by l.bank_account
$function$;
