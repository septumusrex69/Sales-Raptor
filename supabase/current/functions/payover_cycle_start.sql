-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_cycle_start(p_at timestamp with time zone)
CREATE OR REPLACE FUNCTION public.payover_cycle_start(p_at timestamp with time zone)
 RETURNS date
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  d date := (p_at at time zone 'Africa/Johannesburg')::date;
begin
  if extract(day from d) >= 11 then
    return date_trunc('month', d)::date + 10;
  end if;
  return (date_trunc('month', d) - interval '1 month')::date + 10;
end $function$;
