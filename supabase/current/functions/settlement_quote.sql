-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_quote(p_account uuid)
CREATE OR REPLACE FUNCTION public.settlement_quote(p_account uuid)
 RETURNS TABLE(capital numeric, interest numeric, costs numeric, total numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v record;
begin
  if not exists (select 1 from public.debtor_accounts where id = p_account) then return; end if;
  select * into v from public.settlement_snapshot_for_reader(p_account);
  capital := v.capital; interest := v.interest; costs := v.costs; total := v.capital + v.interest + v.costs;
  return next;
end
$function$;
