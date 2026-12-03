-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- companies_money_guard()
CREATE OR REPLACE FUNCTION public.companies_money_guard()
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
    when new.commission_rate is distinct from old.commission_rate
      or new.commission_bands is distinct from old.commission_bands
      or new.commission_bands_source is distinct from old.commission_bands_source
      or new.commission_bands_dated is distinct from old.commission_bands_dated
      or new.commission_tiers is distinct from old.commission_tiers then 'the commission'
    when new.banking_details is distinct from old.banking_details
      or new.bank_account_holder is distinct from old.bank_account_holder
      or new.bank_name is distinct from old.bank_name
      or new.bank_branch_code is distinct from old.bank_branch_code
      or new.bank_account_number is distinct from old.bank_account_number then 'the bank details'
  end;
  if v_col is not null and not public.has_capability('finance.view') then
    raise exception 'Changing a client''s % is not yours to do. Ask somebody who works the trust account.', v_col
      using errcode = '42501';
  end if;
  return new;
end $function$;
