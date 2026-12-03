-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- debtor_accounts_money_guard()
CREATE OR REPLACE FUNCTION public.debtor_accounts_money_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_col text;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  v_col := case
    when new.company_id is distinct from old.company_id then 'the client'
    when new.handover_id is distinct from old.handover_id then 'the batch'
    when new.import_batch_id is distinct from old.import_batch_id then 'the import'
    when new.source is distinct from old.source then 'where it came from'
    when new.case_number is distinct from old.case_number then 'the case number'
    when new.capital_handed_over is distinct from old.capital_handed_over then 'the capital handed over'
    when new.capital_outstanding is distinct from old.capital_outstanding then 'the capital outstanding'
    when new.in_duplum_ceiling is distinct from old.in_duplum_ceiling
      or new.in_duplum is distinct from old.in_duplum then 'the in duplum ceiling'
    when new.commission_rate is distinct from old.commission_rate then 'the commission rate'
    when new.interest_rate_annual is distinct from old.interest_rate_annual
      or new.interest_from is distinct from old.interest_from then 'the interest'
    when new.default_date is distinct from old.default_date then 'the date of default'
    when new.opening_as_at is distinct from old.opening_as_at
      or new.opening_capital is distinct from old.opening_capital
      or new.opening_fees is distinct from old.opening_fees
      or new.opening_interest is distinct from old.opening_interest then 'the opening position'
    when new.handover_date is distinct from old.handover_date
      or new.handover_balance is distinct from old.handover_balance
      or new.handover_interest is distinct from old.handover_interest
      or new.handover_legal_fees is distinct from old.handover_legal_fees
      or new.payments_to_date is distinct from old.payments_to_date then 'what was handed over'
    when new.swordfish_balance_at_import is distinct from old.swordfish_balance_at_import
      or new.swordfish_fees_at_import is distinct from old.swordfish_fees_at_import
      or new.swordfish_interest_taken is distinct from old.swordfish_interest_taken
      or new.swordfish_costs_taken is distinct from old.swordfish_costs_taken
      or new.swordfish_opening_on is distinct from old.swordfish_opening_on
      or new.swordfish_receipt_fees is distinct from old.swordfish_receipt_fees then 'the Swordfish figures'
    when new.ended_as is distinct from old.ended_as
      or new.ended_on is distinct from old.ended_on
      or new.ended_at is distinct from old.ended_at
      or new.ended_by is distinct from old.ended_by then 'how the account ended'
    when new.is_test_account is distinct from old.is_test_account then 'the test mark'
  end;
  if v_col is not null then
    raise exception 'An account''s figures are not changed directly: % is set by the payment, the closing or the import that owns it.', v_col
      using errcode = '42501';
  end if;
  return new;
end $function$;
