-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_account_balances(p_rows jsonb)
CREATE OR REPLACE FUNCTION public.record_account_balances(p_rows jsonb)
 RETURNS integer
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  with r as (
    select (x->>'account_id')::uuid as account_id, (x->>'version')::bigint as version,
           (x->>'balance')::numeric as balance, (x->>'to_settle')::numeric as to_settle,
           (x->>'as_at')::date as as_at
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
  ), w as (
    insert into public.account_balances as b (account_id, balance, to_settle, as_at, ledger_version, computed_version, computed_at)
    select account_id, balance, to_settle, as_at, version, version, public.raptor_now() from r
    on conflict (account_id) do update
       set balance = excluded.balance, to_settle = excluded.to_settle, as_at = excluded.as_at,
           computed_version = excluded.computed_version, computed_at = public.raptor_now()
     where b.computed_version is null
        or excluded.computed_version > b.computed_version
        or (excluded.computed_version = b.computed_version and excluded.as_at >= b.as_at)
    returning 1
  )
  select count(*)::integer from w;
$function$;
