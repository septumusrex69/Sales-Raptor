-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- collections_by_payover()
CREATE OR REPLACE FUNCTION public.collections_by_payover()
 RETURNS TABLE(pays_on date, into_trust numeric, paid_direct numeric, payments integer, runs_into_trust numeric, runs_paid_direct numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with pay as (
    select coalesce(
             (select public.payover_pays_on(r.period_end)
                from public.payment_allocations a join public.payover_runs r on r.id = a.payover_run_id
               where a.payment_id = p.id and r.status <> 'void' limit 1),
             case when p.paid_to_client and public.ptc_on_next_payover()
                  then ((date_trunc('month', p.allocated_on) + interval '10 days')
                        + case when extract(day from p.allocated_on) >= 11 then interval '1 month' else interval '0' end)::date
                  else public.payover_pays_on(public.payover_cycle_end(public.payover_cycle_start(p.allocated_on::timestamptz)))
             end) as pays_on,
           p.paid_to_client, p.amount
      from public.account_payments p
     where p.allocated_on is not null and p.reversed_at is null and p.rejected_at is null
       and not p.is_demo and not p.paid_over_in_swordfish
  ),
  booked as (
    select public.payover_pays_on(r.period_end) as pays_on,
           sum(l.payment_amount) filter (where l.line_kind = 'trust') as trust,
           sum(l.payment_amount) filter (where l.line_kind = 'ptc') as direct
      from public.payover_run_lines l
      join public.payover_runs r on r.id = l.run_id
     where r.status <> 'void'
     group by 1
  ),
  counted as (
    select pays_on, coalesce(sum(amount) filter (where not paid_to_client), 0) as trust,
           coalesce(sum(amount) filter (where paid_to_client), 0) as direct, count(*)::integer as n
      from pay group by pays_on
  )
  select coalesce(c.pays_on, b.pays_on), round(coalesce(c.trust, 0), 2), round(coalesce(c.direct, 0), 2),
         coalesce(c.n, 0), round(coalesce(b.trust, 0), 2), round(coalesce(b.direct, 0), 2)
    from counted c full join booked b on b.pays_on = c.pays_on
   where public.has_capability('finance.view')
   order by 1
$function$;
