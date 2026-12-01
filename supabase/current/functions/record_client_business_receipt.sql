-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_client_business_receipt(p_run uuid, p_amount numeric, p_received_on date, p_reference text, p_note text)
CREATE OR REPLACE FUNCTION public.record_client_business_receipt(p_run uuid, p_amount numeric, p_received_on date, p_reference text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid;
begin
  select company_id into v_company from public.payover_runs where id = p_run;
  if v_company is null then raise exception 'No such payover run.' using errcode = 'P0002'; end if;
  return public.record_client_payment(v_company, p_amount, p_received_on, p_reference, p_note);
end $function$;
