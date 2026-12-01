-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_run_blockers(p_run uuid)
CREATE OR REPLACE FUNCTION public.payover_run_blockers(p_run uuid)
 RETURNS TABLE(kind text, detail text, amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from (
  select 'needs_rate',
         'No commission rate on ' || count(*) || ' account(s); the client would be paid all of it',
         sum(l.to_capital)
    from public.payover_run_lines l
   where l.run_id = p_run and l.needs_rate
  having count(*) > 0
  union all
  select 'excess_credit',
         count(*) || ' payment(s) came to more than the account owed; say what happens to the credit',
         sum(l.excess_credit)
    from public.payover_run_lines l
    join public.payment_allocations a on a.id = l.allocation_id
   where l.run_id = p_run and l.excess_credit > 0 and a.excess_disposal is null
  having count(*) > 0
  union all
  select 'awaiting_approval',
         count(*) || ' receipt(s) dated in this cycle still wait for approval; approve them first, or park them in suspense',
         sum(p.amount)
    from public.payover_runs r
    join public.debtor_accounts d on d.company_id = r.company_id
    join public.account_payments p on p.account_id = d.id
   where r.id = p_run
     and p.approved_at is null and p.rejected_at is null and p.reversed_at is null and p.suspended_at is null
     and not p.is_demo and not p.paid_over_in_swordfish
     and public.payment_cycle_day(p) between r.period_start and r.period_end
  having count(*) > 0
  union all
  select 'no_client_code',
         'This client has no code, so the invoice number is provisional (' || r.invoice_number || ')',
         null::numeric
    from public.payover_runs r
    join public.companies c on c.id = r.company_id
   where r.id = p_run and nullif(btrim(coalesce(c.code, '')), '') is null
  ) b
   where public.has_capability('finance.view') or public.payover_cron_caller()
$function$;
