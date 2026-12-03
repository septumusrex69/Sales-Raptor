-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_cycle_tiles(p_period_start date)
CREATE OR REPLACE FUNCTION public.payover_cycle_tiles(p_period_start date DEFAULT NULL::date)
 RETURNS TABLE(money_received numeric, due_to_clients numeric, unmatched_count integer, unmatched_amount numeric, waiting_count integer, needs_review_count integer, ready_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with cyc as (select coalesce(p_period_start, public.payover_cycle_start(public.raptor_now())) as s),
  bounds as (
    select s, (s::timestamp) at time zone 'Africa/Johannesburg' as f,
           ((public.payover_cycle_end(s) + 1)::timestamp) at time zone 'Africa/Johannesburg' as t
      from cyc
  )
  select
    coalesce((select sum(a.payment_amount) from public.payment_allocations a
               join public.account_payments p on p.id = a.payment_id, bounds b
              where a.status <> 'reversed' and not a.paid_to_client
                and public.payment_cycle_day(p) >= b.s and public.payment_cycle_day(p) <= public.payover_cycle_end(b.s)), 0),
    coalesce((select sum(r.net_payover) from public.payover_runs r, cyc
               where r.period_start = cyc.s and r.status <> 'void'), 0),
    0, 0,
    coalesce((select count(*)::integer from public.payover_runs r, cyc
               where r.period_start = cyc.s and r.status in ('needs_review', 'ready', 'approved', 'sent')), 0),
    coalesce((select count(*)::integer from public.payover_runs r, cyc
               where r.period_start = cyc.s and r.status = 'needs_review'), 0),
    coalesce((select count(*)::integer from public.payover_runs r, cyc
               where r.period_start = cyc.s and r.status = 'ready'), 0)
   where public.has_capability('finance.view')
$function$;
