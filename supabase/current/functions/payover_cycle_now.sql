-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_cycle_now()
CREATE OR REPLACE FUNCTION public.payover_cycle_now()
 RETURNS TABLE(period_start date, period_end date, days_left integer, today date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.has_capability('finance.view') then
    raise exception 'Trust is for people with finance access.' using errcode = '42501';
  end if;
  return query
  select s, public.payover_cycle_end(s),
         (public.payover_cycle_end(s) - public.raptor_today())::integer,
         public.raptor_today()
    from (select public.payover_cycle_start(public.raptor_now()) as s) c;
end $function$;
