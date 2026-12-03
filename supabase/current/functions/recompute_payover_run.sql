-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- recompute_payover_run(p_run uuid)
CREATE OR REPLACE FUNCTION public.recompute_payover_run(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t record;
begin
  if not public.has_capability('finance.view') and not public.payover_cron_caller() then
    raise exception 'Trust is for people with finance access.' using errcode = '42501';
  end if;
  select
    coalesce(sum(l.to_capital)              filter (where l.line_kind not in ('carried','charge') and not l.paid_to_client), 0) as trust_capital,
    coalesce(sum(l.commission)              filter (where l.line_kind not in ('carried','charge') and not l.paid_to_client), 0) as trust_commission,
    coalesce(sum(l.payment_amount)          filter (where l.line_kind not in ('carried','charge') and l.paid_to_client), 0)     as ptc_received,
    coalesce(sum(l.to_interest + l.to_costs) filter (where l.line_kind not in ('carried','charge') and l.paid_to_client), 0)    as ptc_fees,
    coalesce(sum(l.to_capital)              filter (where l.line_kind not in ('carried','charge') and l.paid_to_client), 0)     as ptc_capital,
    coalesce(sum(l.commission)              filter (where l.line_kind not in ('carried','charge') and l.paid_to_client), 0)     as ptc_commission,
    coalesce(sum(l.commission_vat)          filter (where l.line_kind not in ('carried','charge')), 0) as commission_vat,
    coalesce(sum(l.carried_amount)          filter (where l.line_kind = 'carried'), 0)  as carried_in,
    coalesce(sum(l.charge_amount)           filter (where l.line_kind = 'charge'), 0)   as charges,
    /* AN OVERPAYMENT THE FIRM DECIDED TO RELEASE, and ONLY one that was decided. It is not
       recovered capital -- the debtor paid more than the account owed -- so no commission is taken
       on it and it is added whole. An undecided excess is still holding the run on needs_review
       and reaches nobody. */
    coalesce(sum(l.excess_credit) filter (where a.excess_disposal = 'released'), 0) as released
  into t
  from public.payover_run_lines l
  left join public.payment_allocations a on a.id = l.allocation_id
  where l.run_id = p_run;

  update public.payover_runs r
     set trust_capital = t.trust_capital,
         trust_commission = t.trust_commission,
         due_to_client = t.trust_capital - t.trust_commission,
         ptc_received = t.ptc_received,
         ptc_fees_taken = t.ptc_fees,
         ptc_capital = t.ptc_capital,
         ptc_commission = t.ptc_commission,
         due_to_bf = t.ptc_fees + t.ptc_commission,
         commission_vat = t.commission_vat,
         carried_in = t.carried_in,
         charges_set_off = t.charges,
         excess_released = t.released,
         net_payover = (t.trust_capital - t.trust_commission)
                     - (t.ptc_fees + t.ptc_commission)
                     - t.commission_vat
                     + t.carried_in
                     - t.charges
                     + t.released,
         status = case when exists (select 1 from public.payover_run_blockers(p_run))
                       then 'needs_review' else 'ready' end
   where r.id = p_run and public.payover_run_is_open(r.status);
end $function$;
