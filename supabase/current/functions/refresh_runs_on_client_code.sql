-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refresh_runs_on_client_code()
CREATE OR REPLACE FUNCTION public.refresh_runs_on_client_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  if new.code is not distinct from old.code then return new; end if;
  for r in select id, period_end from public.payover_runs
            where company_id = new.id and public.payover_run_is_open(status) loop
    update public.payover_runs
       set invoice_number = public.payover_invoice_number(new.id, r.period_end)
     where id = r.id;
    perform public.recompute_payover_run(r.id);
  end loop;
  return new;
end $function$;
