-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- propose_settlement_discount(p_account uuid, p_pct numeric, p_note text)
CREATE OR REPLACE FUNCTION public.propose_settlement_discount(p_account uuid, p_pct numeric, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v record; v_total numeric; v_amount numeric; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_pct is null or p_pct <= 0 or p_pct >= 100 then
    raise exception 'A discount is more than 0%% and less than 100%%.' using errcode = '22023';
  end if;
  select * into v from public.settlement_snapshot(p_account);
  v_total := v.capital + v.interest + v.costs;
  v_amount := round(v_total * (1 - p_pct / 100), 2);
  v_id := public.propose_settlement(p_account, v_amount, v_total,
    'A ' || to_char(p_pct, 'FM990.###') || '% discount' || coalesce(' -- ' || nullif(btrim(p_note), ''), ''));
  update public.account_settlements set discount_pct = p_pct where id = v_id;
  return v_id;
end
$function$;
