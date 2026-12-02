-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_cash_by_cycle()
CREATE OR REPLACE FUNCTION public.trust_cash_by_cycle()
 RETURNS TABLE(period_start date, period_end date, pays_on date, is_open boolean, for_clients numeric, for_firm numeric, firm_set_off numeric, firm_other numeric, for_debtors numeric, unplaced numeric, total numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with e as (
    select x.party, x.amount, x.payment_id, x.allocation_id, x.reason,
           coalesce(x.payover_run_id,
             case when x.reason like 'Payment reversed:%' then a.reversal_carried_run_id
                  else a.payover_run_id end) as run_id,
           coalesce(a.paid_to_client, false) or x.reason like 'Paid to the business account%' as ptc,
           coalesce(ap.allocated_on, p.allocated_on,
                    (x.entry_at at time zone 'Africa/Johannesburg')::date) as on_day
      from public.trust_creditor_entries x
      left join public.payment_allocations a on a.id = x.allocation_id
      left join public.account_payments ap on ap.id = a.payment_id
      left join public.account_payments p on p.id = x.payment_id
  ),
  placed as (
    select coalesce(r.period_start, public.payover_cycle_start(e.on_day::timestamptz)) as cyc,
           e.party, e.amount, e.ptc, e.reason,
           (e.party = 'client' and coalesce(e.reason, '') like '%Paid straight to the client%') as ptc_fee,
           (e.payment_id is not null or e.allocation_id is not null) as from_receipt,
           coalesce(public.firm_run_settled(r.id), false) as run_paid
      from e left join public.payover_runs r on r.id = e.run_id
  ),
  agg as (
    select cyc,
      coalesce(sum(amount) filter (where party = 'client' and not ptc and not run_paid), 0)
        + coalesce(sum(amount) filter (where ptc_fee and not run_paid), 0) as clients_open,
      coalesce(-sum(amount) filter (where ptc_fee and not run_paid), 0) as ptc_waiting,
      coalesce(sum(amount) filter (where party = 'client' and not ptc and run_paid), 0) as kept_back,
      coalesce(sum(amount) filter (where party = 'firm' and from_receipt), 0) as firm_earned,
      coalesce(sum(amount) filter (where party = 'firm' and not from_receipt
                                    and coalesce(reason, '') not like 'PTC share recovered%'
                                    and coalesce(reason, '') not like 'Charges recovered from payover %'), 0)
        + coalesce(-sum(amount) filter (where party = 'client'
                                         and coalesce(reason, '') like 'Charges set off against payover %'), 0) as firm_other,
      coalesce(sum(amount) filter (where party = 'debtor'), 0) as debtors,
      coalesce(sum(amount) filter (where party = 'unidentified'), 0) as unknown
      from placed group by cyc
  )
  select a.cyc, public.payover_cycle_end(a.cyc), public.payover_pays_on(public.payover_cycle_end(a.cyc)),
         public.raptor_today() <= public.payover_cycle_end(a.cyc),
         round(a.clients_open, 2), round(a.firm_earned + a.kept_back + a.ptc_waiting, 2), round(a.kept_back, 2),
         round(a.firm_other, 2), round(a.debtors, 2), round(a.unknown, 2),
         round(a.clients_open + a.kept_back + a.ptc_waiting + a.firm_earned + a.firm_other + a.debtors + a.unknown, 2)
    from agg a
   where public.has_capability('finance.view')
     and (round(a.clients_open, 2) <> 0 or round(a.kept_back + a.firm_earned + a.ptc_waiting, 2) <> 0
          or round(a.firm_other, 2) <> 0 or round(a.debtors, 2) <> 0 or round(a.unknown, 2) <> 0)
   order by a.cyc
$function$;
