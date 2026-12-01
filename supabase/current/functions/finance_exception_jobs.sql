-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- finance_exception_jobs()
CREATE OR REPLACE FUNCTION public.finance_exception_jobs()
 RETURNS TABLE(allocation_id uuid, account_id uuid, company_id uuid, client text, case_number text, debtor text, kind text, problem text, amount numeric, action text, run_id uuid, run_status text, occurred_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select e.allocation_id, e.account_id, e.company_id, c.name,
         d.case_number,
         public.debtor_full_name(d.debtor_first_name, d.debtor_second_name, d.debtor_surname),
         e.kind, e.problem, e.amount,
         case e.kind
           when 'needs_rate' then 'Set rate'
           when 'excess_credit' then 'Refund or reallocate'
           when 'closed_account' then 'Re-open or return'
           else 'Look at it' end,
         a.payover_run_id, r.status, e.computed_at
    from public.finance_exceptions e
    join public.debtor_accounts d on d.id = e.account_id
    join public.companies c on c.id = e.company_id
    left join public.payment_allocations a on a.id = e.allocation_id
    left join public.payover_runs r on r.id = a.payover_run_id
   where public.has_capability('finance.view')
   order by case e.kind when 'needs_rate' then 1 when 'excess_credit' then 2 else 3 end,
            e.amount desc nulls last
$function$;
