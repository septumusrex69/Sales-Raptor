-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_entries(p_party text, p_who text)
CREATE OR REPLACE FUNCTION public.trust_entries(p_party text, p_who text)
 RETURNS TABLE(id uuid, entry_at timestamp with time zone, reason text, amount numeric, balance numeric, account_id uuid, case_number text, debtor_name text, run_id uuid, invoice_number text, on_statement date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with mine as (
    select e.*,
           sum(e.amount) over (order by e.entry_at, e.id rows between unbounded preceding and current row) as running,
           row_number() over (order by e.entry_at desc, e.id desc) as newest
      from public.trust_creditor_entries e
     where public.has_capability('finance.view')
       and e.party = p_party
       and case p_party when 'client' then e.company_id::text = p_who
                        when 'debtor' then coalesce(e.account_id::text, e.party) = p_who
                        else true end
  )
  select m.id, m.entry_at, m.reason, round(m.amount, 2), round(m.running, 2),
         m.account_id, a.case_number,
         nullif(btrim(coalesce(a.debtor_first_name, a.debtor_initials, '') || ' ' || coalesce(a.debtor_surname, '')), ''),
         m.payover_run_id, r.invoice_number, l.txn_date
    from mine m
    left join public.debtor_accounts a on a.id = m.account_id
    left join public.payover_runs r on r.id = m.payover_run_id
    left join public.bank_statement_lines l on l.id = m.bank_line_id
   where m.newest <= 500
   order by m.entry_at desc, m.id desc
$function$;
