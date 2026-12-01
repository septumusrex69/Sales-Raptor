-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_run_takes(p_company uuid, p_period_start date, p_paid_to_client boolean, p_day date)
CREATE OR REPLACE FUNCTION public.payover_run_takes(p_company uuid, p_period_start date, p_paid_to_client boolean, p_day date)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when p_day is null then null
    when p_day >= p_period_start
     and p_day <= case when coalesce(p_paid_to_client, false)
                       then public.payover_ptc_until(public.payover_cycle_end(p_period_start))
                       else public.payover_cycle_end(p_period_start) end
     and not (coalesce(p_paid_to_client, false) and exists (
           select 1 from public.payover_runs e
            where e.company_id = p_company and e.period_start < p_period_start
              and public.payover_run_is_open(e.status)
              and p_day <= public.payover_ptc_until(e.period_end)))
      then 'own'
    when p_day < p_period_start
     and (exists (select 1 from public.payover_runs o
                   where o.company_id = p_company and o.period_start = c.own
                     and o.status in ('approved', 'sent', 'paid'))
          or (c.own < c.oldest
              and not exists (select 1 from public.payover_runs o
                               where o.company_id = p_company and o.period_start = c.own
                                 and public.payover_run_is_open(o.status))))
     and not exists (select 1 from public.payover_runs o
                      where o.company_id = p_company and public.payover_run_is_open(o.status)
                        and o.period_start > c.own and o.period_start < p_period_start)
      then 'late'
  end
  from (select public.payover_cycle_start((p_day::timestamp + time '12:00') at time zone 'Africa/Johannesburg') as own,
               public.payover_cycle_start(((public.payover_cycle_start(public.raptor_now()) - 1)::timestamp + time '12:00')
                                          at time zone 'Africa/Johannesburg') as oldest) c
$function$;
