-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_payover_run_lines()
CREATE OR REPLACE FUNCTION public.protect_payover_run_lines()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_run uuid := coalesce(new.run_id, old.run_id);
  v_status text;
  v_number text;
begin
  select status, invoice_number into v_status, v_number from public.payover_runs where id = v_run;
  if v_status is not null and not public.payover_run_is_open(v_status) then
    raise exception 'Payover run % is %; its lines are an issued invoice.', v_number, v_status;
  end if;
  return coalesce(new, old);
end $function$;
