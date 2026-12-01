-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- bank_lines_to_allocate()
CREATE OR REPLACE FUNCTION public.bank_lines_to_allocate()
 RETURNS TABLE(id uuid, txn_date date, amount numeric, description text, direction text, reference text, bank_account text, bank_account_label text, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id, l.txn_date, l.amount, l.description, l.direction, l.reference,
         l.bank_account, l.bank_account_label, l.status
    from public.bank_statement_lines l
   where public.has_capability('finance.view')
     and l.direction in ('credit', 'debit')
     and l.allocation_kind is null
     and l.status not in ('allocated', 'reconciled')
   order by l.txn_date desc, l.amount, l.id
$function$;
