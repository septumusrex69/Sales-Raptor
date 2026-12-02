-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- raise_account_fee(p_row jsonb, p_fee_count integer)
CREATE OR REPLACE FUNCTION public.raise_account_fee(p_row jsonb, p_fee_count integer)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_account uuid := (p_row->>'account_id')::uuid;
  v_now integer;
begin
  if v_account is null then
    raise exception 'A fee is raised on an account.' using errcode = '22023';
  end if;
  /* ONE CHARGE AT A TIME PER ACCOUNT, for the length of this transaction. An advisory lock rather than a row lock on
     debtor_accounts: this runs as the caller, and a lock that needed UPDATE on the account would refuse people who
     may raise a fee and may not edit the account. */
  perform pg_advisory_xact_lock(hashtextextended('account_fee:' || v_account::text, 0));
  select count(*) into v_now from public.account_fees f where f.account_id = v_account and f.billed;
  if v_now is distinct from p_fee_count then
    return 'stale';
  end if;
  insert into public.account_fees (
    account_id, annexure_item, tariff_effective_from, action_code, description,
    amount_excl_vat, vat_rate, vat_amount, segments, counts_toward_fee_cap, billed,
    incurred_at, source, created_by)
  values (
    v_account, p_row->>'annexure_item', (p_row->>'tariff_effective_from')::date, p_row->>'action_code',
    p_row->>'description',
    (p_row->>'amount_excl_vat')::numeric, (p_row->>'vat_rate')::numeric, (p_row->>'vat_amount')::numeric,
    coalesce((p_row->>'segments')::integer, 1), coalesce((p_row->>'counts_toward_fee_cap')::boolean, true),
    coalesce((p_row->>'billed')::boolean, false),
    (p_row->>'incurred_at')::timestamptz, coalesce(p_row->>'source', 'raptor'), (p_row->>'created_by')::uuid);
  return 'inserted';
end $function$;
