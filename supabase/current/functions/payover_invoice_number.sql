-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_invoice_number(p_company uuid, p_period_end date)
CREATE OR REPLACE FUNCTION public.payover_invoice_number(p_company uuid, p_period_end date)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_code text;
  v_base text;
  v_try text;
  n integer := 1;
begin
  select nullif(btrim(coalesce(code, '')), '') into v_code from public.companies where id = p_company;
  v_base := 'PO-' || coalesce(v_code, 'NOCODE') || '-' || to_char(p_period_end, 'YYMM');
  v_try := v_base;
  while exists (select 1 from public.payover_runs where invoice_number = v_try) loop
    n := n + 1;
    v_try := v_base || '-' || n;
  end loop;
  return v_try;
end $function$;
