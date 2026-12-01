-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- unreconciled_payouts()
CREATE OR REPLACE FUNCTION public.unreconciled_payouts()
 RETURNS TABLE(id uuid, txn_date date, amount numeric, description text, candidate_run uuid, candidate_invoice text, candidate_client text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id, l.txn_date, l.amount, l.description,
         r.id, r.invoice_number, c.name
    from public.bank_statement_lines l
    join public.firm_settings f on true
    left join public.payover_runs r
      on r.status in ('approved', 'sent')
     and r.net_payover = abs(l.amount)
    left join public.companies c on c.id = r.company_id
   where public.has_capability('finance.view')
     and l.bank_account = f.trust_account_number
     and l.direction = 'debit'
     and l.payover_run_id is null
     and l.allocation_kind is null
   order by l.txn_date desc
$function$;
