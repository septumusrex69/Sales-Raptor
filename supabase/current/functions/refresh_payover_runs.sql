-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refresh_payover_runs()
CREATE OR REPLACE FUNCTION public.refresh_payover_runs()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_open date := public.payover_cycle_start(public.raptor_now());
  v_last date := public.payover_cycle_start(((v_open - 1)::timestamp) at time zone 'Africa/Johannesburg');
  v_cycle date;
  v_end date;
  v_company uuid;
  v_count integer := 0;
  v_older record;
begin
  if not public.has_capability('finance.view') then
    raise exception 'Trust is for people with finance access.' using errcode = '42501';
  end if;
  /* AN OLDER RUN THAT IS STILL OPEN TAKES ITS OWN RECEIPTS TOO (Raptor H23, 10 Dec). The refresh rebuilt only the
     last cycle and the open one, which is every open run there is while each run is approved in its turn. The
     Prime Medical test had three cycles open at once (Swordfish paid up to 10 Sep, the clock on 11 Dec): a
     September receipt approved now belonged to September's run, which was open and never rebuilt, and no later run
     may take it as late while its own is open -- so it was on no run at all and the remittance came up short
     (Stephan: "The remittance is way off"). Oldest first, and only where something is waiting for it. */
  for v_older in
    select r.company_id, r.period_start
      from public.payover_runs r
     where r.period_start < v_last
       and public.payover_run_is_open(r.status)
       and exists (
         select 1
           from public.payment_allocations a
           join public.account_payments p on p.id = a.payment_id
           join public.debtor_accounts d on d.id = a.account_id
          where d.company_id = r.company_id
            and a.payover_run_id is null
            and a.status <> 'reversed'
            and not p.is_demo
            and not p.paid_over_in_swordfish
            and public.payover_run_takes(r.company_id, r.period_start, a.paid_to_client, public.payment_cycle_day(p)) is not null)
     order by r.period_start, r.company_id
  loop
    perform public.build_payover_run(v_older.company_id, v_older.period_start);
    v_count := v_count + 1;
  end loop;
  foreach v_cycle in array array[v_last, v_open] loop
    v_end := public.payover_cycle_end(v_cycle);
    for v_company in
      select distinct d.company_id
        from public.payment_allocations a
        join public.account_payments p on p.id = a.payment_id
        join public.debtor_accounts d on d.id = a.account_id
       where a.payover_run_id is null
         and a.status <> 'reversed'
         and not p.is_demo
         and not p.paid_over_in_swordfish
         /* S20: THE SAME QUESTION build_payover_run ASKS -- its own cycle by bank or capture date, or late
            onto the next open run -- so a refresh never builds a run that would claim nothing. */
         and public.payover_run_takes(d.company_id, v_cycle, a.paid_to_client, public.payment_cycle_day(p)) is not null
      union
      select r.company_id from public.payover_runs r
       where r.period_start = v_cycle and public.payover_run_is_open(r.status)
      /*
       * A CHARGE TO SET OFF IS A REASON FOR A RUN ON ITS OWN. A client whose debtors paid nothing
       * this cycle had no run, so a withdrawal raised against it (set_off, "comes off the next
       * payover") had nothing to come off: it sat on the client statement and never reached the
       * queue, and nobody saw that the client owed the firm (the firm, 11 Oct, withdrawing
       * SBB/2006). build_payover_run claims exactly these -- raised by the cycle's end, unclaimed,
       * not cancelled, not paid -- and a run with only a charge on it is below nil: "Client owes
       * us", carried until it is paid or set off.
       */
      union
      select c.company_id from public.client_charges c
       where c.settlement = 'set_off'
         and c.payover_run_id is null
         and c.cancelled_at is null
         and c.paid_at is null
         /* raised before this cycle's payout day: build_payover_run's own window (11 Oct) */
         and c.raised_on < public.payover_pays_on(v_end)
    loop
      if exists (select 1 from public.payover_runs
                  where company_id = v_company and period_start = v_cycle
                    and not public.payover_run_is_open(status)) then
        continue;
      end if;
      perform public.build_payover_run(v_company, v_cycle);
      v_count := v_count + 1;
    end loop;
  end loop;
  return v_count;
end $function$;
