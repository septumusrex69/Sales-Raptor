-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- unallocated_receipts()
CREATE OR REPLACE FUNCTION public.unallocated_receipts()
 RETURNS TABLE(id uuid, txn_date date, amount numeric, description text, reference text, bank_account text, imported_at timestamp with time zone, had_reference boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id, l.txn_date, l.amount, l.description, l.reference, l.bank_account,
         l.imported_at, l.reference is not null
    from public.bank_statement_lines l
   where public.has_capability('finance.view')
     and l.status = 'unallocated'
     and l.direction = 'credit'
     and l.suspended_at is null
   order by l.txn_date desc, l.amount desc, l.id
$function$;
