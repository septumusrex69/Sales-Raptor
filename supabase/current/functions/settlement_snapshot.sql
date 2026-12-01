-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_snapshot(p_account uuid)
CREATE OR REPLACE FUNCTION public.settlement_snapshot(p_account uuid)
 RETURNS TABLE(capital numeric, interest numeric, costs numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o record; b record; v_open numeric;
begin
  select * into o from public.open_interest(p_account, public.raptor_today(), null);
  v_open := coalesce(o.recoverable, 0);
  select * into b from public.engine_balances(p_account, null, v_open);
  capital := round(coalesce(b.capital, 0), 2);
  interest := round(coalesce(b.interest, 0) + v_open, 2);
  costs := round(coalesce(b.costs, 0), 2);
  return next;
end
$function$;
