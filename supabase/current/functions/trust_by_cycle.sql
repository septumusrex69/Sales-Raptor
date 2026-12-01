-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_by_cycle()
CREATE OR REPLACE FUNCTION public.trust_by_cycle()
 RETURNS TABLE(period_start date, period_end date, pays_on date, is_open boolean, to_clients numeric, firm_earned numeric, firm_moved numeric, to_debtors numeric, unplaced numeric, held numeric, runs integer, runs_paid integer, runs_to_do integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with today as (select public.raptor_today() as d),
  placed as (
    select
      coalesce(
        r.period_start,
        public.payover_cycle_start(coalesce(p.allocated_on::timestamptz, p.created_at)),
        public.payover_cycle_start(coalesce(ap.allocated_on::timestamptz, ap.created_at)),
        public.payover_cycle_start(e.entry_at)) as cyc,
      e.party,
      e.amount,
      (e.payment_id is not null or e.allocation_id is not null) as from_receipt
      from public.trust_creditor_entries e
      left join public.account_payments p on p.id = e.payment_id
      left join public.payment_allocations a on a.id = e.allocation_id
      left join public.account_payments ap on ap.id = a.payment_id
      left join public.payover_runs r on r.id = e.payover_run_id
  ),
  agg as (
    select cyc,
      coalesce(sum(amount) filter (where party = 'client'), 0) as to_clients,
      coalesce(sum(amount) filter (where party = 'firm' and from_receipt), 0) as firm_earned,
      coalesce(sum(amount) filter (where party = 'firm' and not from_receipt), 0) as firm_moved,
      coalesce(sum(amount) filter (where party = 'debtor'), 0) as to_debtors,
      coalesce(sum(amount) filter (where party = 'unidentified'), 0) as unplaced,
      coalesce(sum(amount), 0) as held
      from placed
     group by cyc
  )
  select a.cyc,
         public.payover_cycle_end(a.cyc),
         public.payover_pays_on(public.payover_cycle_end(a.cyc)),
         t.d <= public.payover_cycle_end(a.cyc),
         round(a.to_clients, 2), round(a.firm_earned, 2), round(a.firm_moved, 2),
         round(a.to_debtors, 2), round(a.unplaced, 2), round(a.held, 2),
         coalesce((select count(*)::integer from public.payover_runs r
                    where r.period_start = a.cyc and r.status <> 'void'), 0),
         coalesce((select count(*)::integer from public.payover_runs r
                    where r.period_start = a.cyc and r.status = 'paid'), 0),
         coalesce((select count(*)::integer from public.payover_runs r
                    where r.period_start = a.cyc
                      and r.status in ('draft', 'approved', 'sent')
                      and not public.firm_run_settled(r.id)), 0)
    from agg a, today t
   where public.has_capability('finance.view')
     and (round(a.held, 2) <> 0 or round(a.to_clients, 2) <> 0
          or round(a.firm_earned, 2) <> 0 or round(a.to_debtors, 2) <> 0)
   order by a.cyc asc
$function$;
