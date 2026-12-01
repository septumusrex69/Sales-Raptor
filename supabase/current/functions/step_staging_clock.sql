-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- step_staging_clock(p_day date)
CREATE OR REPLACE FUNCTION public.step_staging_clock(p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := public.raptor_today();
  v_closed integer := 0;
  v_refreshed integer := 0;
begin
  perform public.staging_clock_guard();
  if p_day is distinct from v_today + 1 then
    raise exception 'The clock moves one day at a time (it is on %, asked for %).',
      to_char(v_today, 'DD Mon YYYY'), coalesce(to_char(p_day, 'DD Mon YYYY'), 'no date') using errcode = '22023';
  end if;

  update public.staging_clock set business_date = p_day, set_at = now(), set_by = auth.uid() where id;
  if not found then
    insert into public.staging_clock (id, business_date, set_at, set_by) values (true, p_day, now(), auth.uid());
  end if;

  if extract(day from p_day) = 11 then
    v_closed := public.close_payover_cycle(public.payover_cycle_start(p_day::timestamp at time zone 'Africa/Johannesburg' - interval '1 day'));
    v_refreshed := public.refresh_payover_runs();
  end if;

  return jsonb_build_object('day', p_day, 'closed', v_closed, 'refreshed', v_refreshed);
end $function$;
