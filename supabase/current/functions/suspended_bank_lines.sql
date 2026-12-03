-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- suspended_bank_lines()
CREATE OR REPLACE FUNCTION public.suspended_bank_lines()
 RETURNS TABLE(id uuid, txn_date date, amount numeric, description text, reference text, bank_account text, imported_at timestamp with time zone, had_reference boolean, suspended_at timestamp with time zone, suspended_by_name text, suspense_note text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id, l.txn_date, l.amount, l.description, l.reference, l.bank_account,
         l.imported_at, l.reference is not null, l.suspended_at, l.suspended_by_name, l.suspense_note
    from public.bank_statement_lines l
   where public.has_capability('finance.view')
     and l.status = 'unallocated'
     and l.direction = 'credit'
     and l.suspended_at is not null
   order by l.suspended_at desc
$function$;
