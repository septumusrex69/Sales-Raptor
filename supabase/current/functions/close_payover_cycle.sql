-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- close_payover_cycle(p_period_start date)
CREATE OR REPLACE FUNCTION public.close_payover_cycle(p_period_start date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_start date := coalesce(p_period_start, public.payover_cycle_start(public.raptor_now() - interval '1 day'));
  v_end date := public.payover_cycle_end(v_start);
  v_company uuid;
  v_count integer := 0;
begin
  for v_company in
    select distinct d.company_id
      from public.payment_allocations a
      join public.account_payments p on p.id = a.payment_id
      join public.debtor_accounts d on d.id = a.account_id
     where a.payover_run_id is null
       and a.status <> 'reversed'
       and not p.is_demo
       /* THE SAME COLUMN THE BUILD CLAIMS ON, and check-payover-runs holds the two together
          in one loop for exactly this reason: written on different columns, a month's money
          moves between the close and the build and every total still reconciles, so nothing
          anywhere reports it. See build_payover_run for why created_at was never this. */
       and not p.paid_over_in_swordfish
       and public.payover_run_takes(d.company_id, v_start, a.paid_to_client, public.payment_cycle_day(p)) is not null
    union
    select distinct d.company_id
      from public.payment_allocations a
      join public.payover_runs r on r.id = a.payover_run_id
      join public.debtor_accounts d on d.id = a.account_id
     where a.status = 'reversed'
       and r.status in ('approved', 'sent', 'paid')
       and a.reversal_carried_run_id is null
    union
    select r.company_id
      from public.payover_runs r
     where r.status in ('approved', 'sent', 'paid')
       and r.net_payover < 0
       and r.carried_out_run_id is null
       and r.settled_direct_receipt_id is null
       and r.period_start < v_start
  loop
    if exists (select 1 from public.payover_runs
                where company_id = v_company and period_start = v_start
                  and not public.payover_run_is_open(status)) then
      continue;
    end if;
    perform public.build_payover_run(v_company, v_start);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $function$;
