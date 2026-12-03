-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- in_duplum_cost_room(p_account uuid)
CREATE OR REPLACE FUNCTION public.in_duplum_cost_room(p_account uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select public.in_duplum_cost_room(p_account, 0);
$function$;

-- in_duplum_cost_room(p_account uuid, p_interest_pending numeric)
CREATE OR REPLACE FUNCTION public.in_duplum_cost_room(p_account uuid, p_interest_pending numeric)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select greatest(0, greatest(coalesce(d.capital_handed_over, 0), 0)
    - coalesce((select sum(a.amount_recoverable)
                  from public.account_interest_accruals a
                 where a.account_id = d.id), 0)
    - greatest(coalesce(p_interest_pending, 0), 0))
  from public.debtor_accounts d
 where d.id = p_account;
$function$;
